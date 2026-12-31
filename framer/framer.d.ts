declare module "framer" {
  export enum ControlType {
    String = "string",
    Number = "number",
    Boolean = "boolean",
    Color = "color",
    Enum = "enum",
    ResponsiveImage = "responsiveimage",
  }

  export interface PropertyControl<Props = Record<string, unknown>> {
    type: ControlType;
    title?: string;
    defaultValue?: unknown;
    placeholder?: string;
    min?: number;
    max?: number;
    step?: number;
    options?: string[];
    optionTitles?: string[];
    hidden?: (props: Props) => boolean;
  }

  export type PropertyControls<Props = Record<string, unknown>> = {
    [K in keyof Props]?: PropertyControl<Props>;
  };

  export function addPropertyControls<Props>(
    component: unknown,
    controls: PropertyControls<Props>
  ): void;
}
