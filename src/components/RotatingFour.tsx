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

// CSS is in index.html for the base animation
// This component provides the markup and optional sizing

export const RotatingFour: FunctionComponent<Props> = ({
  size = 1,
  animKey = 0,
}) => {
  const baseSize = 32 * size;
  const containerWidth = 20 * size;

  return (
    <span
      className="four-container"
      key={animKey}
      style={{
        width: `${containerWidth}px`,
        height: `${baseSize}px`,
        fontSize: `${baseSize}px`,
      }}
    >
      <span className="four-a">4</span>
      <span className="four-b">4</span>
      <span className="four-c">4</span>
      <span className="four-d">4</span>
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
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '12px',
        padding: '40px',
      }}
    >
      <RotatingFour size={size} />
      {label && (
        <span
          style={{
            color: '#888',
            fontSize: '12px',
            fontFamily: 'monospace',
          }}
        >
          {label}
        </span>
      )}
    </div>
  );
};
