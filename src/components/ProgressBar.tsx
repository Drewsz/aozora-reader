// OWNER: shell agent. Thin determinate / indeterminate progress bar.

export default function ProgressBar({
  value,
  label,
  size = 'normal',
  className = '',
}: {
  /** 0..1; undefined = indeterminate. */
  value?: number;
  label?: string;
  size?: 'thin' | 'normal';
  className?: string;
}) {
  const v = value === undefined ? undefined : Math.min(1, Math.max(0, value));
  return (
    <div
      className={`progress progress--${size}${v === undefined ? ' progress--indeterminate' : ''} ${className}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v === undefined ? undefined : Math.round(v * 100)}
    >
      <div className="progress__fill" style={v === undefined ? undefined : { transform: `scaleX(${v})` }} />
    </div>
  );
}
