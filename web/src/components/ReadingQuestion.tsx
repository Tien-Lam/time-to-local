import { useLayoutEffect, useRef } from "react";
import type { Question } from "../engine/choices";
import { ActionButton } from "./ui/ActionButton";
import "./Rewritten.css";

const COUNTS = ["", "", "two", "three", "four", "five", "six"];

/** Asks what an unclear part of the message means, and keeps the answer open
 * to change. Until then, every reading stays on show. */
export function ReadingQuestion({
  questions,
  onAnswer,
}: {
  questions: readonly Question[];
  onAnswer: (id: string, reading: string | undefined) => void;
}) {
  const groups = useRef(new Map<string, HTMLDivElement>());
  // The pressed button gives way to others, which take over its focus.
  const answered = useRef<string>(undefined);
  useLayoutEffect(() => {
    const group = groups.current.get(answered.current ?? "");
    answered.current = undefined;
    if (group && !group.contains(document.activeElement))
      group.querySelector("button")?.focus({ preventScroll: true });
  });
  const answerWith = (id: string, reading: string | undefined) => {
    answered.current = id;
    onAnswer(id, reading);
  };
  return questions.map((question) => {
    const { id, subject, places, options, chosen } = question;
    const answer = options.find((option) => option.id === chosen);
    const count = COUNTS[options.length] ?? options.length;
    return (
      <div
        className={`reading-question${answer ? "" : " ambiguity"}`}
        key={id}
        ref={(element) => {
          if (element) groups.current.set(id, element);
          else groups.current.delete(id);
        }}
        role="group"
        aria-label={`What ${subject} means`}
        data-answered={!!answer || undefined}
      >
        {/* One place in the page, so a reader hears the answer it leads to. */}
        <p role="status">
          {answer
            ? places
              ? `${subject} read as ${answer.label} time.`
              : `${subject}: ${answer.label.toLowerCase()}.`
            : `${subject} could mean ${count} ${places ? "places" : "times"}.`}
        </p>
        {answer ? (
          <ActionButton
            key="change"
            type="button"
            className="change-reading"
            aria-label={`Change what ${subject} means`}
            onPress={() => answerWith(id, undefined)}
          >
            Change
          </ActionButton>
        ) : (
          options.map((option) => (
            <ActionButton
              key={option.id}
              type="button"
              variant="outline"
              onPress={() => answerWith(id, option.id)}
            >
              {option.label}
            </ActionButton>
          ))
        )}
      </div>
    );
  });
}
