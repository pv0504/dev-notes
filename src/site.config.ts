// Everything personal about the site lives here. Edit freely.
export const SITE = {
  title: 'Dev Notes',
  tagline: 'Notes on computer science, written while learning.',
  // Profile picture in the sidebar. Replace public/avatar.webp to change it.
  avatar: '/avatar.webp',
  description:
    'Written while learning: C++, operating systems, distributed systems, networks, databases, system design and algorithms. Each article covers one idea in depth, with working code.',
  author: 'Revanth',
  locale: 'en-IN',
  // Used for "Edit this page" links. Point it at your repo once it exists.
  repo: 'https://github.com/your-username/translation-unit',
  branch: 'main',
  social: {
    github: 'https://github.com/your-username',
    linkedin: 'https://www.linkedin.com/in/your-handle',
    email: 'mailto:you@example.com',
  },
  homePostCount: 10,
  homeRecentlyUpdated: 5,
  homeTrendingTags: 10,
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
}

export const SUBJECTS: Subject[] = [
  { name: 'C++', slug: 'cpp', code: 'CPP', description: 'Modern C++: ownership, value categories, templates, the standard library and tooling.' },
  { name: 'Operating Systems', slug: 'operating-systems', code: 'OS', description: 'Processes, memory, scheduling, file systems and the kernel interfaces behind them.' },
  { name: 'Distributed Systems', slug: 'distributed-systems', code: 'DIST', description: 'Time, ordering, replication, consensus and failure in systems of many machines.' },
  { name: 'Computer Networks', slug: 'computer-networks', code: 'NET', description: 'TCP/IP, routing, congestion control and what actually happens on the wire.' },
  { name: 'Database Systems', slug: 'database-systems', code: 'DB', description: 'Storage engines, indexing, transactions, isolation and query execution.' },
  { name: 'System Design', slug: 'system-design', code: 'SD', description: 'Trade-offs in building large services: caching, queues, sharding and scale.' },
  { name: 'Algorithms', slug: 'algorithms', code: 'ALGO', description: 'Data structures and algorithms, with proofs and complexity where it matters.' },
];
