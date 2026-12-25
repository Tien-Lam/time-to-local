import { ResizeSafePopover } from "./ResizeSafePopover";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import { flushSync } from "react-dom";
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
import { ComboBox, ComboBoxStateContext } from "react-aria-components/ComboBox";
import { Group } from "react-aria-components/Group";
import { resolveZone, zoneName } from "../engine/zones";
import {
  optionId,
  searchZones,
  openingOptions,
  timezoneOptions,
  type ZoneOption as Option,
} from "../engine/zone-search";
import { diagnostic } from "../platform/diagnostics";
import type { Preferences } from "../platform/preferences";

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
  options: readonly Option[];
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
    ["command", "Skyline"],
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

/** Pressing a field that holds a timezone is asking for another one: its text
 * is selected, so that typing replaces it, and the list opens. */
function ZoneInput({
  typed,
  onLeave,
  ...props
}: ComponentProps<typeof Input> & {
  /** The text is being written, rather than a finished choice. */
  typed: boolean;
  /** The Tab key is about to move on, and no suggestion is in focus. */
  onLeave: () => void;
}) {
  const list = useContext(ComboBoxStateContext);
  const entering = useRef(false);
  return (
    <Input
      {...props}
      onPointerDown={({ currentTarget }) => {
        entering.current =
          document.activeElement !== currentTarget || (!list?.isOpen && !typed);
      }}
      onKeyDown={({ key }) => {
        if (key === "Tab" && list?.selectionManager.focusedKey == null)
          onLeave();
      }}
      onMouseUp={(event) => {
        // Safari would now place the caret in the text that focusing selected.
        if (entering.current) event.preventDefault();
      }}
      onTouchEnd={(event) => {
        // React Aria can take a touch for a screen reader's repeated one, as in
        // a page's first half second. It then focuses, and there is no click.
        if (!entering.current || !event.defaultPrevented) return;
        entering.current = false;
        list?.open(null, "manual");
      }}
      onClick={({ currentTarget }) => {
        // A second press places the caret, and a drag selects a part.
        if (
          entering.current &&
          currentTarget.selectionStart === currentTarget.selectionEnd
        )
          currentTarget.setSelectionRange(0, currentTarget.value.length);
        entering.current = false;
        if (!list?.isOpen) list?.open(null, "manual");
      }}
    />
  );
}

export function ZoneChoice({
  id,
  label,
  value,
  onChange,
  placeholder,
  describedBy,
  invalid,
  triggerLabel,
  onTypingChange,
}: ChoiceProps & {
  placeholder: string;
  describedBy?: string;
  invalid?: boolean;
  triggerLabel: string;
  /** Whether a name is being typed with its suggestions open. It may not name
   * a timezone yet. */
  onTypingChange?: (typing: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  // React Aria builds ListBox collections even while their popovers are closed.
  // Keep the selected item available for first keyboard focus. Populate the full
  // collection on first opening and retain it through dismissal and exit.
  const [choicesLoaded, setChoicesLoaded] = useState(false);
  /** What the list is searched for. Opening it by hand on a timezone
   * already named shows the opening list. */
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(false);
  /** Typed text chooses nothing yet. Otherwise "EST" would close the list on
   * the other choices as soon as it named one. */
  const [typed, setTyped] = useState(false);
  const [draft, setDraft] = useState(value);
  const typing = open && typed;
  const reportTyping = useRef(onTypingChange);
  reportTyping.current = onTypingChange;
  // Before the Tab key moves on, so that it lands on what stays.
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    // The first letter shows a moment before the list opens for it.
    if (typing || !typed || wasOpen.current) reportTyping.current?.(typing);
    wasOpen.current = open;
  }, [typing, typed, open, draft]);
  const selectedOptions = useMemo(
    () => timezoneOptions.filter((option) => option.id === optionId(value)),
    [value],
  );
  const selected = selectedOptions[0]?.id;
  const found = useMemo(
    () => (query.trim() ? searchZones(query) : openingOptions(selected)),
    [query, selected],
  );
  const options = choicesLoaded ? found : selectedOptions;
  const resolved = resolveZone(value, "");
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
  return (
    <ComboBox
      className="choice-combo"
      onOpenChange={(next, trigger) => {
        if (next) setChoicesLoaded(true);
        if (next && trigger === "manual") {
          // An unfinished name keeps its suggestions.
          setQuery(resolved ? "" : displayValue);
          setTyped(false);
        }
        setOpen(next);
      }}
      aria-label={label}
      inputValue={displayValue}
      onInputChange={(next) => {
        if (next !== displayValue) {
          setDraft(next);
          setQuery(next);
          setTyped(true);
          setChoicesLoaded(true);
          onTypingChange?.(true);
          commit(next);
        }
      }}
      value={typed ? null : (optionId(value) ?? null)}
      onChange={(key) => {
        if (key !== null) {
          setDraft(String(key));
          setTyped(false);
          commit(String(key));
        }
      }}
      items={options}
      allowsCustomValue
      allowsEmptyCollection
      isInvalid={invalid}
      validationBehavior="aria"
    >
      <Group className="choice-control">
        <ZoneInput
          typed={typed}
          // What an unfinished name takes away must be gone before the browser
          // looks for the next control.
          onLeave={() => flushSync(() => onTypingChange?.(false))}
          id={id}
          placeholder={placeholder}
          aria-describedby={describedBy}
          autoComplete="off"
          onFocus={({ currentTarget }) => {
            // As the Tab key does. The list's button and a tap on the middle
            // of the field move focus here without a press of their own. Focus
            // is also announced again while someone types.
            if (!editing) {
              currentTarget.select();
              // Safari moves the caret after a focus that the page asked for.
              queueMicrotask(() => {
                if (document.activeElement === currentTarget)
                  currentTarget.select();
              });
            }
            // Focusing must not replace the displayed city with its IANA ID:
            // that changes the text/caret while the user starts an edit.
            setDraft(displayValue);
            setEditing(true);
            diagnostic("ui.zone-focus", {
              field: id === "target-zone" ? "target-zone" : "source-zone",
            });
          }}
          onBlur={({ currentTarget }) => {
            // Another window took over. The field is still in use here.
            if (document.activeElement === currentTarget) return;
            setEditing(false);
            setTyped(false);
          }}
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
        <ChoiceItems
          options={options}
          byValue
          // "UTC+8" and "Denver, CO" work without standing in the list.
          emptyMessage={resolved ? zoneName(resolved) : undefined}
        />
      </ResizeSafePopover>
    </ComboBox>
  );
}
