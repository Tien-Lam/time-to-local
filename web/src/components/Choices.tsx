import { ResizeSafePopover } from "./ResizeSafePopover";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Select,
  SelectValue,
  Button,
  ListBox,
  ListBoxItem,
  Text,
} from "react-aria-components/Select";
import { Input } from "./ui/Input";
import { ControlIcon } from "./ui/ControlIcon";
import { ComboBox } from "react-aria-components/ComboBox";
import { Group } from "react-aria-components/Group";
import {
  AMBIGUOUS,
  normalizeName,
  offsetZone,
  countryNames,
  placeNames,
  zoneIds,
  zoneName,
} from "../engine/zones";
import { FORMER_ZONES } from "../engine/gazetteer";
import { diagnostic } from "../platform/diagnostics";
import type { Preferences } from "../platform/preferences";

type Option = { id: string; label: string; description?: string };
type ChoiceProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
};
export function Chevron() {
  return <ControlIcon name="chevron" />;
}
function ChoiceItems({
  options,
  byValue = false,
  emptyMessage = "No matches. Try a city, timezone or UTC offset.",
}: {
  options: Option[];
  byValue?: boolean;
  emptyMessage?: string;
}) {
  return (
    <ListBox
      className="choice-list"
      items={options}
      // A suggestion appearing under the pointer must not become the value
      // committed by Tab. Arrow navigation and option presses still select.
      shouldFocusOnHover={byValue ? false : undefined}
      renderEmptyState={() => (
        <div className="choice-empty">{emptyMessage}</div>
      )}
    >
      {(item) => (
        <ListBoxItem
          id={item.id}
          textValue={byValue ? item.id : item.label}
          data-value={item.id}
          className="choice-item"
        >
          <div className="choice-item-text">
            <Text slot="label">{item.label}</Text>
            {item.description && (
              <Text slot="description">{item.description}</Text>
            )}
          </div>
          <ControlIcon name="check" className="choice-check" />
        </ListBoxItem>
      )}
    </ListBox>
  );
}
type Appearance = Pick<Preferences, "design" | "theme">;
const appearanceOptions: (Option & Appearance)[] = (
  [
    ["command", "Original"],
    ["aqua", "Aqua"],
  ] as const
).flatMap(([design, designLabel]) =>
  (
    [
      ["dark", "Dark"],
      ["light", "Light"],
      ["system", "System"],
    ] as const
  ).map(([theme, themeLabel]) => ({
    id: `${design}-${theme}`,
    label: `${designLabel} ${themeLabel}`,
    design,
    theme,
  })),
);

/** The header button opens one list holding every design and theme pair. */
export function AppearanceChoice({
  design,
  theme,
  onChange,
}: Appearance & { onChange: (value: Appearance) => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener("hashchange", close);
    return () => window.removeEventListener("hashchange", close);
  }, []);
  const value = `${design}-${theme}`;
  return (
    <Select
      isOpen={open}
      onOpenChange={setOpen}
      aria-label="Appearance"
      value={value}
      onChange={(key) => {
        const next = appearanceOptions.find((option) => option.id === key);
        if (next) onChange({ design: next.design, theme: next.theme });
      }}
    >
      <Button aria-label="Appearance" data-value={value}>
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="8" />
          <path d="M12 4a8 8 0 0 0 0 16Z" fill="currentColor" stroke="none" />
        </svg>
        <span className="appearance-label">Appearance</span>
        <SelectValue className="sr-only">
          {appearanceOptions.find((option) => option.id === value)?.label}
        </SelectValue>
      </Button>
      <ResizeSafePopover
        className="choice-popover appearance-menu"
        inert={!open}
        aria-hidden={!open}
        placement="bottom end"
        offset={8}
        containerPadding={12}
      >
        <ChoiceItems options={appearanceOptions} />
      </ResizeSafePopover>
    </Select>
  );
}

const timezoneOptions: Option[] = [
  { id: "UTC", label: "UTC" },
  ...zoneIds
    .filter((zone) => zone !== "UTC")
    .map((zone) => ({ id: zone, label: zoneName(zone), description: zone })),
  ...[...placeNames, ...countryNames]
    // The timezone itself is already listed under its own name.
    .filter(
      ({ name, zone }, index, all) =>
        normalizeName(name) !== normalizeName(zoneName(zone)) &&
        all.findIndex((place) => place.name === name) === index,
    )
    .map(({ name, zone }) => ({ id: name, label: name, description: zone })),
];
// Abbreviations denote fixed offsets; choosing a regional city would silently
// replace their meaning in summer. Require an explicit choice of fixed offset.
for (const [abbreviation, meanings] of Object.entries(AMBIGUOUS)) {
  for (const [minutes, meaning] of meanings) {
    const id = offsetZone(minutes);
    const existing = timezoneOptions.find((option) => option.id === id);
    if (existing) existing.description += ` · ${abbreviation}: ${meaning}`;
    else
      timezoneOptions.push({
        id,
        label: `UTC${id}`,
        description: `${abbreviation}: ${meaning} · fixed offset`,
      });
  }
}
const placeIds = new Set(
  [...placeNames, ...countryNames].map(({ name }) => name),
);
const searchText = new Map(
  timezoneOptions.map((option) => [
    option.id,
    normalizeName(`${option.id} ${option.label} ${option.description || ""}`),
  ]),
);
/** "New York" finds that city, and "America/New_York" every place on its clock. */
const matches = (option: string, query: string) =>
  (placeIds.has(option) && !query.includes("/")
    ? normalizeName(option)
    : (searchText.get(option) ?? normalizeName(option))
  ).includes(normalizeName(query));
const optionIds = new Set(timezoneOptions.map((option) => option.id));
const placeByName = new Map(
  [...placeIds].map((name) => [normalizeName(name), name]),
);
/** The option of a value saved under an earlier spelling or timezone name. */
const optionId = (value: string) =>
  [
    value,
    FORMER_ZONES[value],
    value === value.toLowerCase()
      ? placeByName.get(normalizeName(value))
      : undefined,
  ].find((id) => id !== undefined && optionIds.has(id));

export function ZoneChoice({
  id,
  label,
  value,
  onChange,
  placeholder,
  describedBy,
  invalid,
  triggerLabel,
}: ChoiceProps & {
  placeholder: string;
  describedBy?: string;
  invalid?: boolean;
  triggerLabel: string;
}) {
  const [open, setOpen] = useState(false);
  // React Aria builds ListBox collections even while their popovers are closed.
  // Keep the selected item available for first keyboard focus. Populate the full
  // collection on first opening and retain it through dismissal and exit.
  const [choicesLoaded, setChoicesLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const selectedOptions = useMemo(
    () => timezoneOptions.filter((option) => option.id === optionId(value)),
    [value],
  );
  const options = choicesLoaded ? timezoneOptions : selectedOptions;
  const displayValue = editing
    ? draft
    : selectedOptions.length
      ? selectedOptions[0].label
      : value;
  const current = useRef(value);
  current.current = value;
  const commit = (next: string) => {
    if (next !== current.current) {
      current.current = next;
      onChange(next);
    }
  };
  const ambiguous = Object.hasOwn(AMBIGUOUS, value.trim().toUpperCase());
  return (
    <ComboBox
      className="choice-combo"
      onOpenChange={(next) => {
        if (next) setChoicesLoaded(true);
        setOpen(next);
      }}
      aria-label={label}
      inputValue={displayValue}
      onInputChange={(next) => {
        if (next !== displayValue) {
          setDraft(next);
          commit(next);
        }
      }}
      value={optionId(value) ?? null}
      onChange={(key) => {
        if (key !== null) {
          setDraft(String(key));
          commit(String(key));
        }
      }}
      defaultItems={options}
      defaultFilter={matches}
      allowsCustomValue
      allowsEmptyCollection
      isInvalid={invalid}
      validationBehavior="aria"
    >
      <Group className="choice-control">
        <Input
          id={id}
          placeholder={placeholder}
          aria-describedby={describedBy}
          autoComplete="off"
          onFocus={() => {
            // Focusing must not replace the displayed city with its IANA ID:
            // that changes the text/caret while the user starts an edit.
            setDraft(displayValue);
            setEditing(true);
            diagnostic("ui.zone-focus", {
              field: id === "target-zone" ? "target-zone" : "source-zone",
            });
          }}
          onBlur={() => setEditing(false)}
        />
        <Button
          className="choice-toggle"
          aria-label={triggerLabel}
          onPress={() =>
            diagnostic("ui.zone-open", {
              field: id === "target-zone" ? "target-zone" : "source-zone",
            })
          }
        >
          <Chevron />
        </Button>
      </Group>
      <ResizeSafePopover
        className="choice-popover"
        inert={!open}
        aria-hidden={!open}
        placement="bottom start"
        offset={8}
        containerPadding={12}
        isNonModal
      >
        {ambiguous && (
          <p className="choice-guidance">
            {value.trim().toUpperCase()} has multiple meanings. Choose a fixed
            offset below, or search for the sender’s city. Regional cities
            account for daylight saving time.
          </p>
        )}
        <ChoiceItems options={options} byValue />
      </ResizeSafePopover>
    </ComboBox>
  );
}
