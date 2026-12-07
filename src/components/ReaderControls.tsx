// Reader controls (shown inside a BottomSheet): font size, line spacing, theme, furigana, direction.
import type { FuriganaMode, ReaderSettings, Theme, WritingMode } from '../types';

export const FONT_MIN = 14;
export const FONT_MAX = 32;
export const LH_MIN = 1.6;
export const LH_MAX = 3.0;

const THEMES: { id: Theme; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'sepia', label: 'Sepia' },
  { id: 'dark', label: 'Dark' },
];

const FURIGANA: { id: FuriganaMode; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'source', label: 'Source only' },
  { id: 'off', label: 'Off' },
];

const DIRECTIONS: { id: WritingMode; label: string }[] = [
  { id: 'horizontal', label: 'Horizontal' },
  { id: 'vertical', label: 'Vertical' },
];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round1 = (v: number) => Math.round(v * 10) / 10;

type Props = {
  settings: ReaderSettings;
  onChange: (patch: Partial<ReaderSettings>) => void;
  /** Set to false to show vertical text as "coming later". */
  verticalAvailable?: boolean;
};

export default function ReaderControls({ settings, onChange, verticalAvailable = true }: Props) {
  const { fontSize, lineHeight, theme, furigana, writingMode } = settings;
  return (
    <div className="rc">
      <div className="rc-row">
        <span className="rc-label" id="rc-size">
          Text size
        </span>
        <div className="rc-stepper" role="group" aria-labelledby="rc-size">
          <button
            type="button"
            className="rc-step"
            aria-label="Smaller text"
            disabled={fontSize <= FONT_MIN}
            onClick={() => onChange({ fontSize: clamp(fontSize - 1, FONT_MIN, FONT_MAX) })}
          >
            <span style={{ fontSize: '0.8em' }}>A</span>−
          </button>
          <output className="rc-value" aria-live="polite">
            {fontSize}
          </output>
          <button
            type="button"
            className="rc-step"
            aria-label="Larger text"
            disabled={fontSize >= FONT_MAX}
            onClick={() => onChange({ fontSize: clamp(fontSize + 1, FONT_MIN, FONT_MAX) })}
          >
            <span style={{ fontSize: '1.15em' }}>A</span>+
          </button>
        </div>
      </div>

      <div className="rc-row">
        <label className="rc-label" htmlFor="rc-lh">
          Line spacing
        </label>
        <div className="rc-slider">
          <input
            id="rc-lh"
            type="range"
            min={LH_MIN}
            max={LH_MAX}
            step={0.1}
            value={lineHeight}
            onChange={(e) =>
              onChange({ lineHeight: clamp(round1(Number(e.target.value)), LH_MIN, LH_MAX) })
            }
          />
          <output className="rc-value" htmlFor="rc-lh">
            {lineHeight.toFixed(1)}
          </output>
        </div>
      </div>

      <div className="rc-row">
        <span className="rc-label" id="rc-theme">
          Theme
        </span>
        <div className="rc-swatches" role="radiogroup" aria-labelledby="rc-theme">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={theme === t.id}
              className={`rc-swatch rc-swatch-${t.id}`}
              onClick={() => onChange({ theme: t.id })}
            >
              <span className="rc-swatch-dot" aria-hidden="true">
                あ
              </span>
              <span className="rc-swatch-label">{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="rc-row">
        <span className="rc-label" id="rc-furi">
          Furigana
        </span>
        <Segmented
          labelledBy="rc-furi"
          options={FURIGANA}
          value={furigana}
          onChange={(v) => onChange({ furigana: v })}
        />
      </div>

      <div className="rc-row">
        <span className="rc-label" id="rc-dir">
          Direction
        </span>
        <Segmented
          labelledBy="rc-dir"
          options={DIRECTIONS.map((d) =>
            d.id === 'vertical' && !verticalAvailable
              ? { ...d, label: 'Vertical (coming later)', disabled: true }
              : d,
          )}
          value={writingMode}
          onChange={(v) => onChange({ writingMode: v })}
        />
      </div>
    </div>
  );
}

function Segmented<T extends string>({
  options,
  value,
  onChange,
  labelledBy,
}: {
  options: { id: T; label: string; disabled?: boolean }[];
  value: T;
  onChange: (v: T) => void;
  labelledBy: string;
}) {
  return (
    <div className="rc-seg" role="radiogroup" aria-labelledby={labelledBy}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          disabled={o.disabled}
          className="rc-seg-btn"
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
