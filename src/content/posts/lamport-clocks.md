---
title: "Lamport clocks: ordering events without synchronised time"
description: "Physical clocks drift, so distributed systems order events logically. How Lamport timestamps work, what the happens-before relation guarantees, and what it does not."
date: 2026-11-26
category: "Distributed Systems"
tags: ["time", "ordering", "consistency"]
---

On a single machine, "which event happened first?" has an easy answer: read the clock. Across machines it does not. Clocks drift by milliseconds, NTP corrections can make a clock jump backwards, and a message can arrive before the receiver's clock says it was sent.

Leslie Lamport's 1978 paper *Time, Clocks, and the Ordering of Events in a Distributed System* gave up on physical time and defined an ordering based on causality instead.

## Happens-before

Event *a* **happens before** event *b* (written *a → b*) if:

1. *a* and *b* are on the same process and *a* comes first, or
2. *a* is sending a message and *b* is receiving that same message, or
3. there is some *c* with *a → c* and *c → b* (transitivity).

If neither *a → b* nor *b → a*, the events are **concurrent**. Neither could have influenced the other.

## The algorithm

Each process keeps a single integer counter `C`.

- Before every local event, increment: `C = C + 1`.
- When sending a message, increment and attach `C` to the message.
- When receiving a message with timestamp `t`: `C = max(C, t) + 1`.

```cpp title="lamport.hpp"
#include <algorithm>
#include <cstdint>

class LamportClock {
public:
    std::uint64_t tick() { return ++time_; }                // local event or send
    std::uint64_t receive(std::uint64_t remote) {
        time_ = std::max(time_, remote) + 1;
        return time_;
    }
    std::uint64_t now() const { return time_; }

private:
    std::uint64_t time_ = 0;
};
```

## What it guarantees

**If *a → b* then *C(a) < C(b)*.** Causally related events always get increasing timestamps.

The converse is **not** true. *C(a) < C(b)* does not mean *a* happened before *b*. The two events may be concurrent and just happen to have different counters.

> [!IMPORTANT]
> Lamport timestamps can give you *a* total order consistent with causality, but they cannot tell you whether two events were concurrent. For that you need vector clocks, which keep one counter per process.

## A total order

Ties are possible: two processes can both produce timestamp 5. Break ties with the process ID, comparing `(timestamp, process_id)` pairs. Every node then sorts events the same way, and the order never contradicts causality.

That is enough to build useful things. Lamport's paper uses it for a distributed mutual exclusion algorithm: every node queues requests ordered by `(timestamp, id)` and the request at the head of every queue holds the lock.

## Lamport vs vector clocks

| | Lamport clock | Vector clock |
| --- | --- | --- |
| State per process | one integer | one integer per process |
| Message overhead | 8 bytes | grows with cluster size |
| *a → b* implies *C(a) < C(b)* | yes | yes |
| *C(a) < C(b)* implies *a → b* | no | yes |
| Detects concurrency | no | yes |

## Takeaways

- Distributed systems order events by causality, not by wall-clock time.
- A Lamport clock is one counter: increment on each event, take the max plus one on receive.
- Timestamps respect happens-before, but a smaller timestamp does not prove an earlier event.
- Add the process ID for a total order. Use vector clocks when you need to detect concurrency.
