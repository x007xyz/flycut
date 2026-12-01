<template>
  <Popover>
    <PopoverTrigger as-child>
      <span class="ai-connect cursor-pointer select-none text-sm flex items-center mr-6">
        <span class="ai-status w-2 h-2 rounded-full mr-2" :data-status="bridgeStatus" :class="dotClass" />
        AI
      </span>
    </PopoverTrigger>
    <PopoverContent align="center" class="w-70 text-sm space-y-3">
      <div class="flex items-center justify-between">
        <span>{{ t('本地 MCP 服务') }}</span>
        <Switch class="mcp-bridge-switch" :model-value="bridgeOn" @update:model-value="onBridge" />
      </div>
      <p class="text-xs text-gray-500">{{ bridgeText }}</p>
      <div v-if="bridgeOn && bridgeStatus !== 'insecure'" class="flex items-center gap-2">
        <Input v-model="code" class="mcp-pairing-code h-8" :placeholder="t('配对码')" @keyup.enter="onPair" />
        <Button size="sm" variant="outline" :disabled="!code.trim()" @click="onPair">{{ t('配对') }}</Button>
      </div>
      <div class="flex items-center justify-between">
        <span>WebMCP</span>
        <Switch class="webmcp-switch" :model-value="webMcpActive" :disabled="!webMcpSupported" @update:model-value="onWebMcp" />
      </div>
      <p class="text-xs text-gray-500">{{ webMcpSupported ? t('把编辑命令注册为页面工具，供浏览器内的 AI 调用') : t('当前浏览器不支持 WebMCP') }}</p>
    </PopoverContent>
  </Popover>
</template>

<script setup lang="ts">
  import { t } from '@/lib/i18n';
  import { computed, onMounted, ref } from 'vue';
  import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
  import { Switch } from '@/components/ui/switch';
  import { Input } from '@/components/ui/input';
  import { Button } from '@/components/ui/button';
  import { bridgeEnabled, bridgePort, bridgeStatus, pairingCode, setBridgeEnabled, setPairingCode, startBridge } from '@/commands/bridge';
  import { modelContext, setWebMcpEnabled, startWebMcp, webMcpActive } from '@/commands/webmcp';

  const bridgeOn = ref(bridgeEnabled());
  const code = ref(pairingCode());
  const webMcpSupported = ref(false);
  const dotClass = computed(() => ({
    'bg-green-500': bridgeStatus.value === 'connected' || webMcpActive.value,
    'bg-yellow-500': bridgeStatus.value === 'connecting' && !webMcpActive.value,
    'bg-red-500': (bridgeStatus.value === 'unpaired' || bridgeStatus.value === 'insecure') && !webMcpActive.value,
    'bg-gray-400': (bridgeStatus.value === 'off' || bridgeStatus.value === 'replaced') && !webMcpActive.value
  }));
  const bridgeText = computed(() => ({
    off: t('运行 node mcp/index.mjs 后打开，AI 客户端即可编辑当前工程（端口 {port}）', { port: bridgePort }),
    connecting: t('正在连接 ws://127.0.0.1:{port}，请确认本地 MCP 服务已启动', { port: bridgePort }),
    connected: t('已连接本地 MCP 服务'),
    replaced: t('另一个标签页已连接本地 MCP 服务，重新打开开关可切回本页'),
    insecure: t('本地 MCP 服务需要通过 https 或 localhost 打开 FlyCut 才能配对'),
    unpaired: t('请输入配对码：本地 MCP 服务启动时会打印配对码，也可以让 AI 调用 get_pairing_code 获取')
  }[bridgeStatus.value]));

  function onBridge(value: boolean) {
    bridgeOn.value = Boolean(value);
    if (bridgeOn.value && bridgeStatus.value === 'replaced') setBridgeEnabled(false);
    setBridgeEnabled(bridgeOn.value);
  }

  function onPair() {
    if (code.value.trim()) setPairingCode(code.value);
  }

  function onWebMcp(value: boolean) {
    setWebMcpEnabled(Boolean(value)).catch(error => console.error(error));
  }

  onMounted(() => {
    webMcpSupported.value = Boolean(modelContext());
    startBridge();
    startWebMcp();
  });
</script>
