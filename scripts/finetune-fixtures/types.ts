interface SceneContext {
  id: string;
  title: string;
  setting: string;
  npcs: string[];
}

export type Scene = SceneContext & ({ user: string; lines: string[] } | { turns: number });

export interface World {
  id: string;
  modern?: boolean;
  styles: Record<string, { marker: RegExp; forbidden?: RegExp }>;
  scenes: Scene[];
}
