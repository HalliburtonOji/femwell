export default function SettingsToggle({ label, description, checked, onChange, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      disabled={disabled}
      aria-label={label}
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      style={{
        width: "100%",
        color: "inherit",
        background: "transparent",
        border: "none",
        textAlign: "left",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        padding: "10px 0",
        cursor: disabled ? "default" : "pointer",
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <p
          style={{
            fontSize: 13,
            fontWeight: 600,
            color: "var(--plum)",
            margin: 0,
          }}
        >
          {label}
        </p>
        {description && (
          <p
            style={{
              fontSize: 11,
              color: "var(--mauve)",
              margin: "2px 0 0",
              lineHeight: 1.4,
            }}
          >
            {description}
          </p>
        )}
      </div>

      <div
        aria-hidden="true"
        style={{
          width: 42,
          height: 24,
          borderRadius: 9999,
          backgroundColor: checked ? "#504252" : "#DDDAD4",
          position: "relative",
          transition: "background 0.18s",
          cursor: "pointer",
          flexShrink: 0,
        }}
      >
        <div
          style={{
            position: "absolute",
            top: 2,
            left: checked ? 20 : 2,
            width: 20,
            height: 20,
            borderRadius: "50%",
            backgroundColor: "white",
            transition: "left 0.18s",
            boxShadow: "0 1px 3px rgba(0,0,0,0.15)",
          }}
        />
      </div>
    </button>
  );
}
