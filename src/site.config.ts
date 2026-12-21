// Everything personal about the site lives here. Edit freely.
export const SITE = {
  title: 'Dev Notes',
  tagline: 'Notes on computer science, written while learning.',
  // Profile picture in the sidebar. Replace public/rev.webp to change it.
  avatar: '/passport.jpg',
  description:
    'Written while learning: C++, operating systems, distributed systems, networks, databases, system design and algorithms. Each article covers one idea in depth, with working code.',
  author: 'Revanth',
  // Opening paragraph of the home page, under the tagline.
  intro:
    'A personal knowledge base on C++, operating systems, distributed systems, networks, databases, system design and algorithms. Each article takes one idea and works through it in depth, with working code.',
  // Short introduction used on the home page and in the profile card (sidebar avatar).
  bio: 'I write these notes to understand computer science properly: one idea at a time, worked through with real code, and kept here so I can come back to it.',
  locale: 'en-IN',

  // Repository
  repo: 'https://github.com/pv0504/dev-notes',
  branch: 'main',

  // Social links
  social: {
    github: 'https://github.com/pv0504',
    linkedin: 'https://www.linkedin.com/in/venkata-revanth-pola-9103a2251',
    email: 'mailto:pvrevanth04@gmail.com',
  },

  // Recent articles listed on the home page under the featured one.
  homePostCount: 4,

  // Private visitor count: the account name of your https://www.goatcounter.com dashboard.
  // Empty means nothing is counted.
  goatcounter: 'revanth-devnotes',
};
export const NAV = [
  { label: 'Home', href: '/', icon: 'home' },
  { label: 'Subjects', href: '/categories/', icon: 'layers' },
  { label: 'Articles', href: '/articles/', icon: 'file' },
  { label: 'Tags', href: '/tags/', icon: 'tag' },
  { label: 'Archive', href: '/archive/', icon: 'archive' },
  { label: 'About', href: '/about/', icon: 'info' },
] as const;

// Subjects are the top-level categories. The `category` in an article's
// frontmatter must match a `name` here to pick up its slug, code and blurb.
// Order here is the order on the home and subjects pages. A category that is
// used in an article but missing here still works; it is listed after these.
export interface Subject {
  name: string;
  slug: string;
  code: string;
  description: string;
  /** Hue (0-360) of the subject's mark. Optional: unlisted subjects get one derived from their name. */
  hue?: number;
  /** Hide the subject and all its posts from the site. They stay visible in /admin. */
  hidden?: boolean;
}

export const SUBJECTS: Subject[] = [
  { name: 'C++', slug: 'cpp', code: 'CPP', description: 'Modern C++: ownership, value categories, templates, the standard library and tooling.', hue: 215 },
  { name: 'Operating Systems', slug: 'operating-systems', code: 'OS', description: 'Processes, memory, scheduling, file systems and the kernel interfaces behind them.', hue: 25 },
  { name: 'Distributed Systems', slug: 'distributed-systems', code: 'DIST', description: 'Time, ordering, replication, consensus and failure in systems of many machines.', hue: 275 },
  { name: 'Computer Networks', slug: 'computer-networks', code: 'NET', description: 'TCP/IP, routing, congestion control and what actually happens on the wire.', hue: 180 },
  { name: 'Database Systems', slug: 'database-systems', code: 'DB', description: 'Storage engines, indexing, transactions, isolation and query execution.', hue: 45 },
  { name: 'System Design', slug: 'system-design', code: 'SD', description: 'Trade-offs in building large services: caching, queues, sharding and scale.', hue: 340 },
  { name: 'Algorithms', slug: 'algorithms', code: 'ALGO', description: 'Data structures and algorithms, with proofs and complexity where it matters.', hue: 145 },
];

export const isHiddenSubject = (name: string) => SUBJECTS.some((s) => s.name === name && s.hidden);
