/** A few alternatives shown side by side, so both the current choice and the
 * others are visible without opening anything. Native radios own the keyboard. */
export function SegmentedChoice<Value extends string>({
  id,
  label,
  value,
  onChange,
  options,
  highlighted,
  onBlur,
}: {
  id: string;
  label: string;
  value: Value;
  onChange: (value: Value) => void;
  options: { id: Value; label: string; example?: string }[];
  /** Point out the switch when another control sent the user here. */
  highlighted?: boolean;
  onBlur?: () => void;
}) {
  return (
    <div
      id={id}
      className="segmented-choice"
      role="radiogroup"
      aria-labelledby={`${id}-label`}
      data-highlighted={highlighted || undefined}
      onBlur={onBlur}
    >
      <span className="segmented-label" id={`${id}-label`}>
        {label}
      </span>
      <div className="segments">
        {options.map((option) => (
          <label className="segment" key={option.id}>
            <input
              type="radio"
              name={id}
              value={option.id}
              checked={value === option.id}
              onChange={() => onChange(option.id)}
            />
            <span className="segment-face">
              {option.label}
              {option.example && <small>{option.example}</small>}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
