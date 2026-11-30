// Everything personal about the site lives here. Edit freely.
export const SITE = {
  title: 'Translation Unit',
  tagline: 'A C++ engineering journal',
  description:
    'Daily notes on modern C++: ownership, templates, the standard library, performance and the tooling around it.',
  author: 'Sarthak Panda',
  locale: 'en-IN',
  // Used for "Edit this page" links. Point it at your repo once it exists.
  repo: 'https://github.com/your-username/translation-unit',
  branch: 'main',
  social: {
    github: 'https://github.com/your-username',
    linkedin: 'https://www.linkedin.com/in/your-handle',
    email: 'mailto:you@example.com',
  },
  homeRecentCount: 6,
};

export const NAV = [
  { label: 'Articles', href: '/articles/' },
  { label: 'Topics', href: '/categories/' },
  { label: 'Tags', href: '/tags/' },
  { label: 'Archive', href: '/archive/' },
  { label: 'About', href: '/about/' },
];

// Optional descriptions for categories. Any category used in a post works
// without being listed here; listing it just adds a blurb on the topics page.
export const CATEGORY_INFO: Record<string, string> = {
  'Memory & Ownership': 'Smart pointers, RAII, lifetimes and who is responsible for freeing what.',
  Language: 'Core language features: value categories, templates, constexpr and friends.',
  'Standard Library': 'Containers, algorithms and the guarantees the STL actually gives you.',
  Tooling: 'Compilers, sanitizers, build systems and debugging workflows.',
};
