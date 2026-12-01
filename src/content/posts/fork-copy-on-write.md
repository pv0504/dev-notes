---
title: "fork() and copy-on-write: why duplicating a process is cheap"
description: "fork() appears to copy a whole address space, but the kernel copies almost nothing up front. How copy-on-write pages work, and when the copies actually happen."
date: 2026-12-01
category: "Operating Systems"
tags: ["processes", "virtual-memory", "linux"]
---

`fork()` creates a new process that is a copy of the caller: same code, same heap, same stack, same open file descriptors. Read that literally and it sounds expensive. A process with a 2 GB heap would need 2 GB copied before the child could run.

In practice `fork()` on Linux takes well under a millisecond for most processes. The kernel copies the *page tables*, not the pages, and only copies a page when one of the two processes writes to it.

## What fork() returns

```c title="fork.c"
#include <stdio.h>
#include <unistd.h>
#include <sys/wait.h>

int main(void) {
    int x = 10;
    pid_t pid = fork();

    if (pid == 0) {            /* child */
        x += 1;
        printf("child:  x = %d\n", x);
        return 0;
    }
    waitpid(pid, NULL, 0);     /* parent */
    printf("parent: x = %d\n", x);
}
```

```shell
$ gcc fork.c -o fork && ./fork
child:  x = 11
parent: x = 10
```

`fork()` returns twice: `0` in the child and the child's PID in the parent. After the call each process has its own `x`. Changing one does not change the other, which is exactly the behaviour a full copy would give.

## Copy-on-write

Instead of copying memory, the kernel does three things:

1. Duplicates the parent's page tables for the child, so both point at the same physical pages.
2. Marks every writable private page **read-only** in both sets of page tables.
3. Increments a reference count on each shared physical page.

Reads work at full speed in both processes. The first *write* to a shared page causes a page fault. The fault handler sees a copy-on-write page, allocates a fresh physical page, copies the 4 KB, points the writing process at the copy with write permission restored, and resumes the instruction.

| Event | Physical memory used |
| --- | --- |
| Just after `fork()` | Parent's pages, shared. Plus page tables for the child. |
| Child writes to one heap page | One extra 4 KB page |
| Child calls `exec()` | Child's mappings are dropped. Shared pages go back to parent-only. |

> [!NOTE]
> The page tables themselves still have to be copied, and for very large processes that becomes the dominant cost. This is one reason `vfork()` and `posix_spawn()` exist.

## fork() + exec()

Most `fork()` calls are followed almost immediately by `exec()`, which replaces the child's address space with a new program. Without copy-on-write, all the copying would be thrown away a few microseconds later. With it, the child touches only a handful of pages (its stack, a few variables) before `exec()` discards everything.

```c
pid_t pid = fork();
if (pid == 0) {
    execlp("ls", "ls", "-l", (char *)NULL);
    _exit(127);                /* only reached if exec fails */
}
```

> [!TIP]
> Use `_exit()` rather than `exit()` in a child that failed to `exec`. `exit()` flushes stdio buffers that were copied from the parent, so buffered output can be printed twice.

## Where copy-on-write still costs you

- **Write-heavy children.** If the child writes to most of its memory, every page eventually gets copied, one page fault at a time. That is slower than one bulk copy.
- **Redis-style snapshots.** Redis forks to write a snapshot while the parent keeps serving writes. Every page the parent modifies during the snapshot is duplicated, so memory use can briefly approach 2x.
- **Transparent huge pages.** With 2 MB pages, a single byte written triggers a 2 MB copy. This is why databases often recommend disabling THP.

## Takeaways

- `fork()` copies page tables, not memory. Pages are shared read-only until someone writes.
- The first write to a shared page faults, and the kernel copies just that page.
- `fork()` followed by `exec()` is cheap because almost nothing is ever copied.
- Large, write-heavy processes still pay for copy-on-write, one page fault per page.
