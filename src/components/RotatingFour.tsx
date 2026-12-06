/**
 * Rotating 4 component - D4DA brand animation
 * Four "4"s rotate through 4 positions in sync with the 4.444s cycle
 *
 * Usage:
 * - In D4DA title logo
 * - As loading spinner
 * - Wherever the brand animation is needed
 */
import type { FunctionComponent } from 'preact';

interface Props {
  /** Size multiplier (1 = 32px base) */
  size?: number;
  /** Animation key to restart animation (change to reset) */
  animKey?: number;
}

// CSS is in `src/styles/components/rotating-four.css`.

export const RotatingFour: FunctionComponent<Props> = ({
  size = 1,
  animKey = 0,
}) => {
  const baseSize = 32 * size;
  const containerWidth = 20 * size;

  return (
    <span
      className="d4-four-container"
      key={animKey}
      // Decoration: without this a loading status is read out as "4 4 4 4 Opening your rooms".
      aria-hidden="true"
      style={{
        width: `${containerWidth}px`,
        height: `${baseSize}px`,
        fontSize: `${baseSize}px`,
      }}
    >
      <span className="d4-four-a">4</span>
      <span className="d4-four-b">4</span>
      <span className="d4-four-c">4</span>
      <span className="d4-four-d">4</span>
    </span>
  );
};

/**
 * Loading spinner using the rotating 4
 * Displays centered with optional label
 */
export const LoadingFour: FunctionComponent<{
  label?: string;
  size?: number;
}> = ({ label, size = 1.5 }) => {
  return (
    <div
      className="d4-flex d4-flex-col d4-items-center"
      style={{ gap: 'var(--d4-space-6)', padding: 'var(--d4-space-12)' }}
    >
      <RotatingFour size={size} />
      {label && (
        <span
          className="d4-text-muted d4-mono"
          style={{ fontSize: 'var(--d4-text-sm)' }}
        >
          {label}
        </span>
      )}
    </div>
  );
};
