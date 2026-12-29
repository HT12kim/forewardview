declare module 'osmtogeojson' {
  export default function convert(payload: unknown, options: { flatProperties: boolean }): {
    features: Array<{ id: string | number; geometry: unknown; properties: Record<string, string> }>;
  };
}
