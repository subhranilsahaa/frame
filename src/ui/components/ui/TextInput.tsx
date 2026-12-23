import React, { useId, useRef, useState } from 'react';
import { X } from 'lucide-react';

export interface TextInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string | null;
  onClear?: () => void;
}

export function TextInput({
  label,
  error,
  onClear,
  value,
  id: explicitId,
  style,
  ...rest
}: TextInputProps): React.ReactElement {
  const autoId = useId();
  const inputId = explicitId ?? autoId;

  const inputBox = (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center', width: '100%' }}>
      <input
        id={inputId}
        value={value}
        aria-invalid={error ? 'true' : undefined}
        style={{
          width: '100%',
          minHeight: 'var(--target-size)',
          padding: onClear && value ? '4px calc(var(--target-size) + 4px) 4px 8px' : '4px 8px',
          borderRadius: 'var(--radius-control)',
          border: `1px solid ${error ? 'var(--status-destructive)' : 'var(--border-subtle)'}`,
          backgroundColor: 'var(--surface-sunken)',
          color: 'var(--text-primary)',
          fontSize: 'var(--text-input, 0.8125rem)',
          ...style,
        }}
        {...rest}
      />
      {onClear && typeof value === 'string' && value.length > 0 ? (
        <button
          type="button"
          aria-label="Clear input"
          onClick={onClear}
          style={{
            position: 'absolute',
            right: 0,
            background: 'transparent',
            border: 'none',
            color: 'var(--text-muted)',
            cursor: 'pointer',
            display: 'grid',
            placeItems: 'center',
            minWidth: 'var(--target-size)',
            minHeight: 'var(--target-size)',
          }}
        >
          <X size={13} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', width: '100%' }}>
      {label ? (
        <label htmlFor={inputId} style={{ fontSize: 'var(--text-sm, 0.75rem)', color: 'var(--text-secondary)' }}>
          {label}
        </label>
      ) : null}
      {inputBox}
      {error ? (
        <span role="alert" style={{ fontSize: 'var(--text-sm, 0.75rem)', color: 'var(--status-destructive)' }}>
          {error}
        </span>
      ) : null}
    </div>
  );
}

export interface NumberInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'defaultValue' | 'onChange' | 'onBlur' | 'onFocus' | 'onKeyDown'> {
  label?: string;
  value: number;
  onValueCommit: (value: number) => void;
}

// Keep incomplete edits local. Clamping each keystroke prevents replacing values
// such as 1920 with 1080 or entering negative and fractional numbers.
export function NumberInput({ label, id: explicitId, style, value, min, max, onValueCommit, ...rest }: NumberInputProps): React.ReactElement {
  const autoId = useId();
  const inputId = explicitId ?? autoId;

  const [draft, setDraft] = useState<string | null>(null);
  const cancelRef = useRef(false);

  const input = (
    <input
      id={inputId}
      type="number"
      min={min}
      max={max}
      value={draft ?? (Number.isFinite(value) ? value : '')}
      onFocus={() => { cancelRef.current = false; }}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={(event) => {
        const candidate = event.currentTarget.valueAsNumber;
        const shouldCommit = draft !== null && !cancelRef.current && Number.isFinite(candidate);
        setDraft(null);
        cancelRef.current = false;
        if (!shouldCommit) return;
        const next = Math.max(min === undefined ? -Infinity : Number(min), Math.min(max === undefined ? Infinity : Number(max), candidate));
        if (next !== value) onValueCommit(next);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault();
          // Do not trigger editor-level Space/Enter/Escape shortcuts.
          event.stopPropagation();
          cancelRef.current = event.key === 'Escape';
          event.currentTarget.blur();
        }
      }}
      className="tabular-tc"
      style={{
        width: '100%',
        minWidth: 0,
        boxSizing: 'border-box',
        minHeight: 'var(--target-size)',
        padding: '4px 8px',
        borderRadius: 'var(--radius-control)',
        border: '1px solid var(--border-subtle)',
        backgroundColor: 'var(--surface-sunken)',
        color: 'var(--text-primary)',
        fontSize: 'var(--text-input, 0.8125rem)',
        ...style,
      }}
      {...rest}
    />
  );

  if (!label) return input;
  return (
    <label htmlFor={inputId} style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: 'var(--text-sm, 0.75rem)', color: 'var(--text-secondary)' }}>
      <span>{label}</span>
      {input}
    </label>
  );
}
