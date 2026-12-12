import { describe, expect, it } from '@rstest/core';

import {
  APP_DARK_BG,
  DEFAULT_THEME_ACCENT,
  DEFAULT_THEME_MODE,
  DIRECTOR_ACTIONS_FENCE,
  DIRECTOR_DEFAULT_FIRST_BYTE_TIMEOUT_MS,
  DIRECTOR_DEFAULT_MAX_HISTORY_CHARS,
  DIRECTOR_DEFAULT_MAX_HISTORY_TURNS,
  DIRECTOR_DEFAULT_MAX_REFLECT_ATTEMPTS,
  DIRECTOR_DEFAULT_STREAM_IDLE_TIMEOUT_MS,
  EXPORT_CREDIT_WINDOW,
  EXPORT_MAX_RENDERED_WAV_BYTES,
  IPC_CHANNELS,
  MODEL_PROVIDER_PRESETS,
  PORT_BRIDGE_TAG,
  THEME_ACCENT_PRESETS,
  THEME_BACKGROUND_COLORS,
  UPDATE_DEFAULT_PREFERENCES,
  UPDATE_GITHUB_LATEST_MANIFEST_URL,
  UPDATE_GITHUB_REPO,
  UPDATE_MANIFEST_SCHEMA_VERSION,
} from '../src';

describe('@prismreel/shared barrel exports', () => {
  it('exports director protocol defaults', () => {
    expect(DIRECTOR_ACTIONS_FENCE).toBe('director-actions');
    expect(DIRECTOR_DEFAULT_MAX_HISTORY_TURNS).toBe(12);
    expect(DIRECTOR_DEFAULT_MAX_HISTORY_CHARS).toBe(16_000);
    expect(DIRECTOR_DEFAULT_MAX_REFLECT_ATTEMPTS).toBe(2);
    expect(DIRECTOR_DEFAULT_FIRST_BYTE_TIMEOUT_MS).toBe(30_000);
    expect(DIRECTOR_DEFAULT_STREAM_IDLE_TIMEOUT_MS).toBe(25_000);
  });

  it('exports default theme constants', () => {
    expect(DEFAULT_THEME_MODE).toBe('light');
    expect(APP_DARK_BG).toBe('#161618');
    expect(THEME_BACKGROUND_COLORS).toEqual({ dark: APP_DARK_BG, light: '#ffffff' });
    expect(DEFAULT_THEME_ACCENT).toBe('cyan');
    expect(THEME_ACCENT_PRESETS.map(({ id }) => id)).toEqual(['cyan', 'cobalt', 'violet', 'amber', 'rose', 'graphite']);
  });

  it('exports window, theme, export, agent, and model IPC channels', () => {
    expect(IPC_CHANNELS.WINDOW_GET_STATE).toBe('window:get-state');
    expect(IPC_CHANNELS.THEME_SET_MODE).toBe('theme:set-mode');
    expect(PORT_BRIDGE_TAG).toBe('__prismreel_port__');
    expect(IPC_CHANNELS.AGENT_CONNECT).toBe('agent:connect');
    expect(IPC_CHANNELS.EXPORT_PORT).toBe('export:port');
    expect(IPC_CHANNELS.EXPORT_GET_DIR).toBe('export:get-dir');
    expect(IPC_CHANNELS.EXPORT_PICK_DIR).toBe('export:pick-dir');
    expect(IPC_CHANNELS.EXPORT_RESET_DIR).toBe('export:reset-dir');
    expect(IPC_CHANNELS.EXPORT_OPEN_DIR).toBe('export:open-dir');
    expect(IPC_CHANNELS.MODELS_LIST).toBe('models:list');
    expect(IPC_CHANNELS.MODELS_SAVE).toBe('models:save');
  });

  it('exports ten model presets, including four newly supported OpenAI-compatible providers', () => {
    expect(MODEL_PROVIDER_PRESETS.map(({ id }) => id)).toEqual([
      'deepseek',
      'qwen',
      'kimi',
      'glm',
      'minimax',
      'openai',
      'gemini',
      'anthropic',
      'ollama',
      'openai-compatible',
    ]);
    expect(MODEL_PROVIDER_PRESETS.filter((preset) => !preset.requiresApiKey).map(({ id }) => id)).toEqual(['ollama']);
  });

  it('exports update and export defaults', () => {
    expect(EXPORT_CREDIT_WINDOW).toBe(6);
    expect(EXPORT_MAX_RENDERED_WAV_BYTES).toBe(160 * 1024 * 1024);
    expect(UPDATE_GITHUB_REPO).toBe('liangy0323/prismreel');
    expect(IPC_CHANNELS.UPDATE_GET_STATE).toBe('update:get-state');
    expect(IPC_CHANNELS.UPDATE_STATE_CHANGED).toBe('update:state-changed');
    expect(IPC_CHANNELS.UPDATE_CHECK).toBe('update:check');
    expect(IPC_CHANNELS.UPDATE_DOWNLOAD).toBe('update:download');
    expect(IPC_CHANNELS.UPDATE_INSTALL).toBe('update:install');
    expect(IPC_CHANNELS.UPDATE_VERIFY_LOCAL_FILE).toBe('update:verify-local-file');
    expect(UPDATE_MANIFEST_SCHEMA_VERSION).toBe(1);
    expect(UPDATE_GITHUB_LATEST_MANIFEST_URL.endsWith('/latest.json')).toBe(true);
    expect(UPDATE_DEFAULT_PREFERENCES.autoCheck).toBe(true);
    expect(UPDATE_DEFAULT_PREFERENCES.includePrerelease).toBe(false);
  });
});
