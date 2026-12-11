<script setup lang="ts">
import type { LucideIconName } from '@/components/base/base-icon/icons';
import { useToast } from '@/composables/use-toast';
import type { ToastTone } from '@/types';

const { items, dismissToast } = useToast();

const icons: Record<ToastTone, LucideIconName> = {
  success: 'Check',
  info: 'Info',
  warning: 'CircleAlert',
  error: 'CircleAlert',
};
</script>

<template>
  <teleport to="body">
    <transition-group tag="div" name="base-toast-motion" class="base-toast" aria-label="操作通知">
      <div v-for="item in items" :key="item.id" class="base-toast__item" :data-tone="item.tone">
        <base-icon :icon="icons[item.tone]" class="base-toast__icon" :size="15" aria-hidden="true" />
        <span class="base-toast__message" :role="item.tone === 'error' ? 'alert' : 'status'">{{ item.message }}</span>
        <base-button variant="icon" size="xs" aria-label="关闭提示" @click="dismissToast(item.id)">
          <base-icon icon="X" :size="13" aria-hidden="true" />
        </base-button>
      </div>
    </transition-group>
  </teleport>
</template>

<style lang="scss" src="./index.scss" scoped></style>
