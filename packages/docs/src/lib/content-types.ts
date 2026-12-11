export type DocResource = { label: string; href: string; description?: string };

export type DocSection = {
  id: string;
  title: string;
  paragraphs: string[];
  note?: string;
  code?: string;
  bullets?: string[];
  steps?: string[];
  table?: { caption: string; headers: string[]; rows: string[][] };
  resources?: DocResource[];
  links?: { label: string; address: string; description: string }[];
};

export type Doc = {
  slug: string;
  title: string;
  description: string;
  group: string;
  readTime: string;
  updatedAt?: string;
  sections: DocSection[];
};
