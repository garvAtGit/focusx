import { type SchemaTypeDefinition } from "sanity";
import { postType } from "./postType";
import { releaseNoteType } from "./releaseNoteType";

export const schema: { types: SchemaTypeDefinition[] } = {
  types: [postType, releaseNoteType],
};
