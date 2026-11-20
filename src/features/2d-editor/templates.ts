import type { StaticImageData } from "next/image";
import { Layout } from "@/lib/schema";
import type { EditorFile } from "./schema";
import default2Image from "./templates/default-2room.png";
import default2Layout from "./templates/default-2room.json";
import default3Image from "./templates/default-3room.png";
import default3Layout from "./templates/default-3room.json";
import default4Image from "./templates/default-4room.png";
import default4Layout from "./templates/default-4room.json";
import default5Image from "./templates/default-5room.png";
import default5Layout from "./templates/default-5room.json";
import white3Image from "./templates/white-3room.png";
import white3Layout from "./templates/white-3room.json";
import white4Image from "./templates/white-4room.png";
import white4Layout from "./templates/white-4room.json";

/** Default flats come with their bedroom walls; white flats leave them out. */
export type TemplateKind = "default" | "white";

export interface Template {
  id: string;
  kind: TemplateKind;
  rooms: number;
  /** The floor area the plan was scaled to, in m². */
  areaM2: number;
  /** The plan the walls were traced from, shown under them. */
  image: StaticImageData;
  /** A confirmed layout in the image's pixels, without its underlay. */
  layout: object;
}

/**
 * HDB flat layouts, traced from published plans and scaled to their floor
 * area. Each opens confirmed, with a 2.6 m ceiling, ready for partitions.
 */
export const TEMPLATES: Template[] = [
  {
    id: "default-2room",
    kind: "default",
    rooms: 2,
    areaM2: 40,
    image: default2Image,
    layout: default2Layout,
  },
  {
    id: "default-3room",
    kind: "default",
    rooms: 3,
    areaM2: 68,
    image: default3Image,
    layout: default3Layout,
  },
  {
    id: "default-4room",
    kind: "default",
    rooms: 4,
    areaM2: 93,
    image: default4Image,
    layout: default4Layout,
  },
  {
    id: "default-5room",
    kind: "default",
    rooms: 5,
    areaM2: 113,
    image: default5Image,
    layout: default5Layout,
  },
  {
    id: "white-3room",
    kind: "white",
    rooms: 3,
    areaM2: 68,
    image: white3Image,
    layout: white3Layout,
  },
  {
    id: "white-4room",
    kind: "white",
    rooms: 4,
    areaM2: 93,
    image: white4Image,
    layout: white4Layout,
  },
];

/** The template as a file the editor can open, its plan image underneath. */
export function loadTemplate(template: Template): EditorFile {
  const { image } = template;
  return {
    kind: "layout",
    layout: Layout.parse({
      ...template.layout,
      underlay: {
        src: image.src,
        width: image.width,
        height: image.height,
        opacity: 0.4,
      },
    }),
  };
}
