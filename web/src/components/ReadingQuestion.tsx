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
  return questions.map((question) => {
    const { id, subject, places, options, chosen } = question;
    const answer = options.find((option) => option.id === chosen);
    const count = COUNTS[options.length] ?? options.length;
    return (
      <div
        className="reading-question"
        key={id}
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
            // The answer's button turns into this one, so focus stays here.
            key={0}
            type="button"
            className="change-reading"
            aria-label={`Change what ${subject} means`}
            onPress={() => onAnswer(id, undefined)}
          >
            Change
          </ActionButton>
        ) : (
          options.map((option, index) => (
            <ActionButton
              key={index}
              type="button"
              variant="outline"
              onPress={() => onAnswer(id, option.id)}
            >
              {option.label}
            </ActionButton>
          ))
        )}
      </div>
    );
  });
}
