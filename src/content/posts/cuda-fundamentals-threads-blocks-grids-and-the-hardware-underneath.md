---
title: "CUDA Fundamentals: Threads, Blocks, Grids and the Hardware Underneath"
description: "Your GPU Has 10,752 Cores and Can Still Lose to One CPU Core"
date: 2026-12-17
category: "Cuda"
tags: []
---

If you are new to GPU, it is tempting to jump straight into syntax 

```c
(<<<blocks, threads>>>, cudaMalloc, threadIdx.x)
```

But that works for a day, and then everything starts feeling arbitrary.
And there are some questions

> - Why 32 threads in a warp?
> - Why does a small GPU kernel run slower than a plain C++ loop?
> - Why does dereferencing a GPU pointer crash your program?

## 1. Why GPUs Exist

Every chip has a limited number of transistors. The main design decision is how to use those transistors efficiently.

- **CPU focuses on making individual threads faster.** It dedicates a significant portion of its transistors to large caches (L1, L2, L3), branch prediction, and out-of-order execution. These features help a single thread continue executing efficiently instead of waiting for data from slow main memory.

- **GPU focuses on parallel computation.** Instead of spending as many transistors on complex control logic, it dedicates more resources to arithmetic units and supports thousands of concurrent threads. When one group of threads (a warp) stalls while waiting for memory, the hardware scheduler quickly switches to another ready warp, typically with very little overhead and without requiring software intervention.


## 2. How Do CPUs and GPUs Handle Memory Latency?

### CPU: Finding More Work Within a Thread

```c
int a = arr[0];  // Requires memory access
int b = 10 + 20; // Independent computation
int c = a + b;   // Depends on a
```

A CPU uses techniques such as out-of-order execution to execute independent instructions while waiting for memory.

so instead of waiting for a, it reorders the instruction and does the computation for finding b.

### GPU: Switching Between Warps

Instead of relying primarily on finding independent instructions within a single thread, it keeps multiple warps ready for execution.



> For example, suppose an SM has four resident warps:<br>
> Warp 1 requests data from global memory and stalls.<br>
> The hardware scheduler selects another ready warp, say Warp 2.<br>
> Warp 2 executes while Warp 1 waits for its data.<br>
> If Warp 2 also stalls, the scheduler can select Warp 3 or Warp 4.<br>
> Once Warp 1 receives its data, it becomes eligible for execution again.

![image](/uploads/image-4.png)

The Key Difference
- <mark>CPU:</mark> Tries to find more independent instructions within a thread to execute while waiting for memory.
- <mark>GPU:</mark> Switches to another ready warp while the current warp waits for memory.
Both approaches aim to keep the execution units busy rather than wasting cycles waiting for data. This technique is called <mark>latency hiding through multithreading</mark>.

| Property | CPU | GPU (NVIDIA A40) |
|---|---|---|
| Primary goal | Minimize single-thread latency | Maximize parallel throughput |
| Core count | ≈ 8 to 64 complex cores | 84 SMs (10,752 FP32 CUDA cores) |
| Context switch | OS-managed (thousands of cycles) | Hardware warp switch (1 cycle) |
| Memory bandwidth | ≈ 40 to 100 GB/s (DDR4/DDR5) | ≈ 696 GB/s (48 GB GDDR6) |
| Best workload | Branchy, sequential, small tasks | Regular, data-parallel, large tasks |
