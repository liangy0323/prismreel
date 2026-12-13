import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { it } from 'node:test';

const require = createRequire(import.meta.url);
const { cleanSnippet, decodeHtmlEntities, extractSourceHost } = require('../../dist/core/web-search-providers.js');
const {
  extractCoreEntityQuery,
  filterRelevantHits,
  runWebSearchQuery,
  toAgentWebSearchReply,
} = require('../../dist/core/web-search-engine.js');

it('免 Key 音乐聚合模式并行融合 iTunes、MusicBrainz、维基与 Bing RSS，并容忍单源异常', async () => {
  const seenUrls = [];
  const fetcher = async (url) => {
    seenUrls.push(String(url));
    if (String(url).startsWith('https://itunes.apple.com/search')) {
      return Response.json({
        results: [
          {
            trackName: 'LEMONADE',
            artistName: 'aespa',
            collectionName: 'MY WORLD - The 3rd Mini Album',
            primaryGenreName: 'K-Pop',
            releaseDate: '2023-05-08T07:00:00Z',
          },
        ],
      });
    }
    if (String(url).startsWith('https://musicbrainz.org/')) {
      return Response.json({
        recordings: [
          {
            title: 'LEMONADE',
            'artist-credit': [{ name: 'aespa' }],
            tags: [
              { name: 'hyperpop', count: 5 },
              { name: 'k-pop', count: 8 },
            ],
          },
        ],
      });
    }
    if (String(url).includes('wikipedia.org')) {
      return Response.json({
        query: {
          search: [
            {
              title: 'My World (EP)',
              snippet: '<b>LEMONADE</b> is a confident hip-hop &amp; dance-pop track by aespa.',
            },
          ],
        },
      });
    }
    if (String(url).startsWith('https://cn.bing.com/search?format=rss')) {
      return new Response(
        `<?xml version="1.0" encoding="utf-8"?><rss><channel><item><title><![CDATA[aespa - LEMONADE 视觉与编曲解析]]></title><description>硬核合成器低音与赛博荧光视觉风格。</description><link>https://www.example-music.com/article?token=secret</link></item></channel></rss>`,
        { headers: { 'content-type': 'application/rss+xml' } }
      );
    }
    // DuckDuckGo 模拟单源超时/失败，不应影响整体成功
    throw new Error('simulated ddg failure');
  };

  const result = await runWebSearchQuery({
    query: 'aespa LEMONADE',
    scope: 'music',
    provider: 'auto',
    fetcher,
  });

  assert.equal(result.ok, true);
  assert.equal(result.providerLabel, '公开聚合');
  assert.deepEqual(result.music, {
    trackName: 'LEMONADE',
    artistName: 'aespa',
    albumName: 'MY WORLD - The 3rd Mini Album',
    genre: 'K-Pop',
    releaseYear: '2023',
    tags: ['k-pop', 'hyperpop'],
  });
  assert.ok(result.hits.length >= 4);
  assert.ok(result.hits.some((hit) => hit.source === 'example-music.com'));
  assert.ok(result.hits.every((hit) => !hit.snippet.includes('<b>') && !hit.source.includes('token=')));

  const reply = toAgentWebSearchReply(result);
  assert.equal(reply.ok, true);
  assert.match(reply.summary, /aespa LEMONADE/);
  assert.equal(reply.data.untrustedReference, true);
  assert.match(reply.data.notice, /外部公开联网检索/);
  assert.ok(seenUrls.some((u) => u.includes('itunes.apple.com')));
});

it('免 Key 通用检索模式不额外调用音乐源，能正常清洗 HTML 实体并去重', async () => {
  const seenUrls = [];
  const fetcher = async (url) => {
    seenUrls.push(String(url));
    if (String(url).startsWith('https://cn.bing.com/search?format=rss')) {
      return new Response(
        `<rss><channel>
          <item><title>液态金属视觉美学</title><description>&lt;p&gt;高反射镀铬与冷蓝霓虹&amp;光晕&lt;/p&gt;</description><link>https://www.design.org/a?utm=1</link></item>
          <item><title>液态金属视觉美学</title><description>重复标题应去重</description><link>https://www.design.org/b</link></item>
        </channel></rss>`
      );
    }
    return new Response('', { status: 404 });
  };

  const result = await runWebSearchQuery({
    query: '液态金属 视觉风格',
    scope: 'general',
    provider: 'auto',
    fetcher,
  });

  assert.equal(result.ok, true);
  assert.equal(result.hits.length, 1);
  assert.equal(result.hits[0].snippet, '高反射镀铬与冷蓝霓虹&光晕');
  assert.equal(result.hits[0].source, 'design.org');
  assert.ok(!seenUrls.some((u) => u.includes('itunes.apple.com')));
  assert.equal(decodeHtmlEntities('A &amp; &#66; &#x43;'), 'A & B C');
  assert.equal(cleanSnippet('<script>alert(1)</script><b>Hello</b>   World'), 'Hello World');
  assert.equal(extractSourceHost('https://www.sub.site.com/p?k=1', 'fallback'), 'sub.site.com');
});

it('BYOK 四大专业搜索引擎均通过安全请求头鉴权，鉴权失败返回脱敏中文提示', async () => {
  const captured = [];
  const secretKey = 'super-secret-search-key-9999';

  const makeFetcher = (handler) => async (url, init) => {
    captured.push({ url: String(url), headers: init?.headers, body: init?.body });
    assert.ok(!String(url).includes(secretKey), 'API Key 绝不可出现在 URL 查询参数中');
    return handler(String(url), init);
  };

  const tavily = await runWebSearchQuery({
    query: 'cyberpunk chrome',
    scope: 'general',
    provider: 'tavily',
    apiKey: secretKey,
    fetcher: makeFetcher(() =>
      Response.json({
        answer: 'High-contrast neon and reflective chrome.',
        results: [{ title: 'Chrome Aesthetic', content: 'Metallic reflections.', url: 'https://art.example/chrome' }],
      })
    ),
  });
  assert.equal(tavily.ok, true);
  assert.equal(tavily.answer, 'High-contrast neon and reflective chrome.');
  assert.equal(tavily.hits[0].source, 'art.example');

  const bocha = await runWebSearchQuery({
    query: '烟雨江南 配色',
    scope: 'general',
    provider: 'bocha',
    apiKey: secretKey,
    fetcher: makeFetcher(() =>
      Response.json({
        data: {
          webPages: {
            value: [
              {
                name: '江南青瓦与黛色',
                summary: '以青灰、水墨与暖灯形成层次。',
                url: 'https://cn.example/ink',
              },
            ],
          },
        },
      })
    ),
  });
  assert.equal(bocha.ok, true);
  assert.equal(bocha.hits[0].title, '江南青瓦与黛色');

  const brave = await runWebSearchQuery({
    query: 'vaporwave',
    scope: 'general',
    provider: 'brave',
    apiKey: secretKey,
    fetcher: makeFetcher(() =>
      Response.json({
        web: { results: [{ title: 'Vaporwave', description: 'Pastel pink and cyan.', url: 'https://wiki.example/v' }] },
      })
    ),
  });
  assert.equal(brave.ok, true);
  assert.equal(brave.hits[0].source, 'wiki.example');

  const serper = await runWebSearchQuery({
    query: 'synthwave',
    scope: 'general',
    provider: 'serper',
    apiKey: secretKey,
    fetcher: makeFetcher(() =>
      Response.json({
        answerBox: { snippet: 'Retro 1980s neon electronic aesthetic.' },
        organic: [{ title: 'Synthwave Guide', snippet: 'Outrun grids and sunsets.', link: 'https://retro.example/s' }],
      })
    ),
  });
  assert.equal(serper.ok, true);
  assert.equal(serper.answer, 'Retro 1980s neon electronic aesthetic.');

  // 401 鉴权错误不泄露明文密钥
  await assert.rejects(
    runWebSearchQuery({
      query: 'test',
      provider: 'tavily',
      apiKey: secretKey,
      fetcher: makeFetcher(() => new Response('Unauthorized: ' + secretKey, { status: 401 })),
    }),
    (error) => error.message.includes('API Key 无效') && !error.message.includes(secretKey)
  );
  assert.ok(captured.length >= 5);
});

it('长查询词自动提取核心实体供音乐与百科接口使用，过滤不相关缓存污染，并精读维基正文与 DDG HTML', async () => {
  assert.equal(extractCoreEntityQuery('aespa LEMONADE_L.mp3 song genre album MV aesthetic'), 'aespa LEMONADE');
  assert.equal(extractCoreEntityQuery('周杰伦 青花瓷 曲风 视觉美学'), '周杰伦 青花瓷');

  const fetcher = async (url) => {
    const raw = String(url);
    if (raw.startsWith('https://itunes.apple.com/search')) {
      // 验证发送给 iTunes 的是精简后的核心实体词
      assert.match(decodeURIComponent(raw), /term=aespa LEMONADE$/);
      return Response.json({
        results: [
          {
            trackName: 'LEMONADE',
            artistName: 'aespa',
            collectionName: 'LEMONADE - The 2nd Album',
            primaryGenreName: 'K-Pop',
            releaseDate: '2026-05-29T00:00:00Z',
          },
        ],
      });
    }
    if (raw.includes('wikipedia.org') && raw.includes('list=search')) {
      return Response.json({
        query: {
          search: [{ pageid: 82990442, title: 'Lemonade (Aespa song)', snippet: 'short fallback' }],
        },
      });
    }
    if (raw.includes('wikipedia.org') && raw.includes('prop=extracts')) {
      return Response.json({
        query: {
          pages: {
            82990442: {
              title: 'Lemonade (Aespa song)',
              extract: '== Composition == It is an EDM song characterized by synth bass rhythm.',
            },
          },
        },
      });
    }
    if (raw.startsWith('https://html.duckduckgo.com/html/')) {
      return new Response(
        `<div class="result__title"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Faespa.fandom.com%2Fwiki%2FLEMONADE">LEMONADE | aespa Wiki</a><a class="result__snippet">EDM dance-pop title track with bright neon visuals.</a></div>`
      );
    }
    if (raw.startsWith('https://cn.bing.com/search?format=rss')) {
      // 模拟代理节点下 Bing 缓存错乱返回的完全无关结果，应被相关性校验彻底剔除
      return new Response(
        `<rss><channel><item><title>云南香格里拉旅游攻略</title><description>高原湖泊与纳西建筑特色</description><link>https://www.zhihu.com/question/1</link></item></channel></rss>`
      );
    }
    return new Response('', { status: 404 });
  };

  const result = await runWebSearchQuery({
    query: 'aespa LEMONADE_L song genre album MV aesthetic',
    scope: 'music',
    provider: 'auto',
    fetcher,
  });

  assert.equal(result.ok, true);
  assert.equal(result.music?.albumName, 'LEMONADE - The 2nd Album');
  assert.ok(result.hits.some((h) => h.snippet.includes('EDM song characterized by synth bass rhythm')));
  assert.ok(result.hits.some((h) => h.source === 'aespa.fandom.com'));
  assert.ok(!result.hits.some((h) => h.title.includes('香格里拉')), '无关缓存结果必须被过滤');
  assert.equal(
    filterRelevantHits([{ title: '无关内容', snippet: '毫无关系', source: 'x.com', kind: 'web' }], 'aespa LEMONADE')
      .length,
    0
  );
});
