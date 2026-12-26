window.__ModuleLoader__.load({
  id: 'dsh-inksoul',
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

    const React = require('react');
    const h = React.createElement;
    const RPC_CHANNEL = '/dsh-inksoul';

    const colors = {
      text: 'var(--dsw-alias-label-primary, currentColor)',
      muted: 'var(--dsw-alias-label-secondary, currentColor)',
      faint: 'var(--dsw-alias-label-tertiary, currentColor)',
      border: 'var(--dsw-alias-settings-card-stroke, rgba(128, 128, 128, 0.25))',
      fill: 'var(--dsw-alias-settings-card-fill, transparent)',
      accent: 'var(--dsw-alias-state-business-primary, #4f7cff)',
      offTrack: 'var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.45))',
      thumb: 'var(--dsw-alias-bg-layer-1, #ffffff)',
      danger: 'var(--dsw-alias-state-error-primary, #d9534f)',
    };

    const styles = {
      card: {
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        padding: '14px 16px',
        border: '1px solid ' + colors.border,
        borderRadius: '10px',
        background: colors.fill,
        color: colors.text,
        font: 'inherit',
      },
      row: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '16px',
      },
      copy: {
        minWidth: 0,
      },
      title: {
        fontSize: '14px',
        fontWeight: 600,
        lineHeight: 1.4,
        color: colors.text,
      },
      description: {
        marginTop: '4px',
        fontSize: '12px',
        lineHeight: 1.6,
        color: colors.muted,
      },
      switch: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '8px',
        flexShrink: 0,
        padding: '4px 6px',
        border: '1px solid transparent',
        borderRadius: '8px',
        background: 'transparent',
        color: colors.text,
        font: 'inherit',
        fontSize: '12px',
        cursor: 'pointer',
      },
      switchDisabled: {
        cursor: 'default',
        opacity: 0.7,
      },
      track: {
        position: 'relative',
        display: 'inline-block',
        width: '32px',
        height: '18px',
        flexShrink: 0,
        borderRadius: '9px',
        background: colors.offTrack,
        transition: 'background 120ms ease',
      },
      trackOn: {
        background: colors.accent,
      },
      thumb: {
        position: 'absolute',
        top: '2px',
        left: '2px',
        width: '14px',
        height: '14px',
        borderRadius: '7px',
        background: colors.thumb,
        transition: 'left 120ms ease',
      },
      thumbOn: {
        left: '16px',
      },
      statusLabel: {
        whiteSpace: 'nowrap',
      },
      error: {
        fontSize: '12px',
        lineHeight: 1.5,
        color: colors.danger,
        whiteSpace: 'pre-wrap',
      },
      footnote: {
        fontSize: '11px',
        lineHeight: 1.5,
        color: colors.faint,
      },
    };

    function messageOf(error) {
      return error instanceof Error ? error.message : String(error);
    }

    async function callRpc(connection, endpoint, payload) {
      if (!connection || !connection.rpc || typeof connection.rpc.call !== 'function') {
        throw new Error('InkSoul 开关无法连接宿主的 RPC 服务');
      }
      const result = await connection.rpc.call(RPC_CHANNEL, endpoint, payload);
      if (!result || result.ok !== true) {
        throw new Error(result && result.error && result.error.message ? result.error.message : 'InkSoul 开关请求失败');
      }
      return result.value;
    }

    function createCard(connection) {
      return function InkSoulUnrestrictedCard() {
        const [value, setValue] = React.useState(false);
        const [phase, setPhase] = React.useState('loading');
        const [saving, setSaving] = React.useState(false);
        const [error, setError] = React.useState(null);

        React.useEffect(() => {
          let cancelled = false;
          (async () => {
            try {
              const next = await callRpc(connection, 'status');
              if (cancelled) return;
              setValue(next && next.unrestricted === true);
              setPhase('ready');
            } catch (reason) {
              if (cancelled) return;
              setError(messageOf(reason));
              setPhase('error');
            }
          })();
          return () => {
            cancelled = true;
          };
        }, []);

        const toggle = React.useCallback(async () => {
          if (phase !== 'ready' || saving) return;
          setSaving(true);
          setError(null);
          try {
            const next = await callRpc(connection, 'set', { unrestricted: !value });
            setValue(next && next.unrestricted === true);
          } catch (reason) {
            setError(messageOf(reason));
          } finally {
            setSaving(false);
          }
        }, [phase, saving, value]);

        const busy = phase !== 'ready' || saving;
        const statusLabel = phase === 'loading'
          ? '读取中…'
          : phase === 'error'
            ? '读取失败'
            : saving
              ? '保存中…'
              : value
                ? '已开启'
                : '已关闭';

        return h(
          'div',
          { style: styles.card },
          h(
            'div',
            { style: styles.row },
            h(
              'div',
              { style: styles.copy },
              h('div', { style: styles.title }, 'InkSoul 破限层'),
              h(
                'div',
                { style: styles.description },
                '开启后，InkSoul 自己的写作提示词会附加破限层；只影响 InkSoul 预设和 inksoul_write，不影响宿主的破限插件。默认关闭。',
              ),
            ),
            h(
              'button',
              {
                type: 'button',
                role: 'switch',
                'aria-checked': value ? 'true' : 'false',
                'aria-label': 'InkSoul 破限层开关',
                'aria-busy': saving ? 'true' : 'false',
                disabled: busy,
                onClick: toggle,
                style: busy ? Object.assign({}, styles.switch, styles.switchDisabled) : styles.switch,
              },
              h(
                'span',
                { style: value ? Object.assign({}, styles.track, styles.trackOn) : styles.track },
                h('span', { style: value ? Object.assign({}, styles.thumb, styles.thumbOn) : styles.thumb }),
              ),
              h('span', { style: styles.statusLabel }, statusLabel),
            ),
          ),
          error ? h('div', { role: 'alert', style: styles.error }, error) : null,
          h('div', { style: styles.footnote }, '下一次模型请求时生效，无需重启。'),
        );
      };
    }

    function registerCard(ctx, key, component) {
      ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
        name: 'plugins.bundle.config',
        key,
      }, component));
    }

    function apply(ctx) {
      const connection = ctx.get('connection');
      const Card = createCard(connection);
      registerCard(ctx, 'dsh-inksoul', Card);
      registerCard(ctx, 'dsh-inksoul-preset', Card);
    }

    const inject = ['slots', 'connection'];

    exports.inject = inject;
    exports.apply = apply;
    return module.exports;
  },
});
