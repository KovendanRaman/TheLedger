/**
 * Minimal prop types for custom Recharts tooltip/legend content.
 * Recharts injects these props at render time, so every field is optional.
 */
export interface ChartDatum {
  name?: string;
  value?: number;
  color?: string;
}

export interface ChartTooltipEntry extends ChartDatum {
  /** The original data row behind this entry. */
  payload?: ChartDatum;
}

export interface ChartTooltipProps {
  active?: boolean;
  payload?: ChartTooltipEntry[];
  label?: string | number;
}
