---
title: "CUDA Fundamentals: Threads, Blocks, Grids and the Hardware Underneath"
description: "Your GPU Has 10,752 Cores and Can Still Lose to One CPU Core"
date: 2026-12-17
category: "Cuda"
tags: []
draft: true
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

![image](/uploads/image-6.png)
| Property | CPU | GPU (NVIDIA A40) |
|---|---|---|
| Primary goal | Minimize single-thread latency | Maximize parallel throughput |
| Core count | ≈ 8 to 64 complex cores | 84 SMs (10,752 FP32 CUDA cores) |
| Context switch | OS-managed (thousands of cycles) | Hardware warp switch (1 cycle) |
| Memory bandwidth | ≈ 40 to 100 GB/s (DDR4/DDR5) | ≈ 696 GB/s (48 GB GDDR6) |
| Best workload | Branchy, sequential, small tasks | Regular, data-parallel, large tasks |

## 2 Inside the GPU Hardware
### 2.1 First, understand the big picture
A GPU is not one giant processor. It consists of multiple smaller processing units called **<mark>Streaming Multiprocessors (SMs).</mark>**

### 2.2 Streaming Multiprocessor (SM)

An SM is one of the fundamental processing units inside an NVIDIA GPU.

**What's inside a single SM?**

- **4 warp schedulers (partitions)**: each one picks a ready warp (32 threads) every clock cycle.
- **128 CUDA cores (32 per partition)**: the math lanes (84 x 128 = 10,752 total on an A40).
- **A big register file**: holds the live variables of hundreds of threads at once, which is why switching warps takes 1 cycle with no OS overhead.
- **On-chip Shared Memory / L1 cache**: small, fast SRAM that only threads on that SM can see

Three practical rules follow directly from how SMs work:

- A block is assigned whole to one SM and never moves. Because every thread in a block lives on the same physical SM, they can share fast __shared__ memory and wait for each other at a barrier (__syncthreads()).
- Blocks can run in any order, and an SM runs multiple blocks at once. As long as an SM has enough registers, shared memory, and warp slots, it packs multiple blocks onto itself so its warp schedulers always have ready warps to switch to. Because blocks are independent, the exact same binary scales from an 8-SM laptop GPU to an 84-SM A40.
- Launching fewer blocks than SMs wastes the chip. If you launch only 10 blocks on an 84-SM A40, 74 SMs sit completely empty.

You can actually watch the hardware scheduler spread your blocks across SMs using the %smid register:

```cpp mark={2}
__device__ unsigned int get_smid() {
  unsigned int smid;
  asm("mov.u32 %0, %%smid;" : "=r"(smid));
  return smid;
}
 
__global__ void showBlocks() {
  if (threadIdx.x == 0) {
    printf("Block %d ran on SM %u\n", blockIdx.x, get_smid());
  }
}
```


Run twice and you will see blocks land on different SMs in a non-deterministic order. That single experiment makes the GPU's block scheduler feel real instead of abstract.

```cpp
showBlocks<<<16, 32>>>(); cudaDeviceSynchronize(); 
```



![image](/uploads/image-10.png)

__shared__ memory is the orange bar right below the 4 partitions, labeled "Shared Memory / L1 Cache (Fast On-Chip SRAM)

![image](/uploads/image-9.png)

Take an **NVIDIA A40** as a concrete example:

> - It has 84 SMs.
> - Each SM is split into 4 partitions, each with its own warp scheduler and 32 CUDA cores (128 cores per SM).
> - Across the whole chip: 84 x 128 = 10,752 FP32 CUDA cores.

When you launch a CUDA function (called a kernel), you organize your work into a Grid of Blocks, and each Block contains Threads. The hardware executes threads in fixed groups of 32 called Warps.
```
Grid (one kernel launch)            GPU (84 SMs on an A40)
  -> Block (e.g., 256 threads)      -> Assigned whole to ONE SM (never split)
       -> Warp (32 threads)         -> Runs on 1 of the SM's 4 warp schedulers
            -> Thread               -> One lane on the CUDA cores
```


![image](/uploads/image-5.png)

### Differences and Similarities

![image](/uploads/image-7.png)

> [!NOTE]
> - A single CPU package consists of cores that contains separate data and instruction layer-1 caches, supported by the layer-2 cache.
> - The layer-3 cache, or last level cache, is shared across multiple cores. 
> - If data is not residing in the cache layers, it will fetch the
> data from the global DDR-4 memory. 
> - The numbers of cores per CPU can go up to 28 or 32 that run up to 2.5 GHz or 3.8 GHz with Turbo mode, depending on make and model. 
> - Caches sizes range up to 2MB L2 cache per core


![image](/uploads/image-8.png)

> [!NOTE]
> A single GPU device consists of multiple Processor Clusters (PC) that contain multiple Streaming Multiprocessors (SM). Each SM
> accommodates a layer-1 instruction cache layer with its associated cores. Typically, one SM uses a dedicated layer-1 cache and a
> shared layer-2 cache before pulling data from global GDDR-5 (or GDDR-6 in newer GPU models) memory. Its architecture is
> tolerant of memory latency.
> Compared to a CPU, a GPU works with fewer, and relatively small, memory cache layers. Reason being is that a GPU has more
> transistors dedicated to computation meaning it cares less how long it takes the retrieve data from memory. The potential memory
> Exploring the GPU Architecture
> access ‘latency’ is masked as long as the GPU has enough computations at hand, keeping it busy.
> A GPU is optimized for data parallel throughput computations.

## Are cores and threads are same?

**NO**
- **CUDA core = hardware**: a physical math unit (ALU) on the chip. An A40 has a fixed number of them: 128 per SM (10,752 total).
- **Thread = software (a unit of work)**: one execution of your kernel function with its own index i and its own register variables. You can launch millions of threads in one kernel, far more than the number of cores.
- **How they connect**: Threads take turns running on the physical CUDA cores in groups of 32 (warps). Think of cores as desks and threads as students taking turns at those desks.


## How a 256-thread block fits on a 128-core SM (A40)
- **128 CUDA cores = active per cycle, NOT max capacity.** An A40 SM has 4 partitions (4 warp schedulers x 32 cores), so it issues instructions for **4 warps (128 threads)** on any single clock cycle.
- **Max resident capacity on 1 A40 SM = 48 warps (1,536 threads).** That is up to **12 warps per partition**, all kept alive in the SM's 256 KB register file.
- **1 block of 256 threads = 8 warps**, split as **2 warps per partition**.
- **Multiple blocks fit on 1 SM:** `1,536 / 256 = up to 6 blocks` on a single SM at once (if registers and shared memory do not run out first).
- **Why over-subscribe cores with extra warps?** When Warp 0 stalls waiting ~400 cycles for DRAM, its partition switches to Warp 4 in 1 cycle on the same 32 CUDA cores, keeping the hardware busy.


## 2.2 How Software Maps to Hardware


### CUDA Software Hierarchy vs GPU Hardware

```mermaid
flowchart LR
    subgraph SW["CUDA Software Abstraction"]
        G["Grid<br/>(One kernel launch)"]
        B["Block<br/>(e.g., 256 threads)"]
        W["Warp<br/>(32 consecutive threads)"]
        T["Thread<br/>(One loop iteration / element)"]
    end

    subgraph HW["NVIDIA A40 Physical Hardware"]
        GPU["Entire GPU<br/>(84 SMs)"]
        SM["One SM<br/>(Block stays on one SM)"]
        PART["One SM Partition<br/>(Warp scheduler)"]
        CORE["CUDA Core Lane<br/>(SIMT execution)"]
    end

    G -->|"Runs on"| GPU
    B -->|"Assigned whole to"| SM
    W -->|"Scheduled by"| PART
    T -->|"Executes through"| CORE

    style SW fill:#e8e5ff,stroke:#777
    style HW fill:#e3f8e5,stroke:#777
```


### Example

Consider the following kernel launch:

```cpp
myKernel<<<4, 256>>>();
```

This launches:

- **4 Blocks**
- **256 Threads per Block**
- **1024 Total Threads**

Since each Warp contains 32 threads:

$$\text{Warps per Block} = \frac{256}{32} = 8$$

$$\text{Total Warps} = 4 \times 8 = 32$$


The GPU scheduler distributes the 4 blocks across available SMs. Each block is assigned to one SM, and its 8 warps are scheduled for execution by that SM's warp schedulers.

**Key Takeaway:** CUDA provides the software abstraction (Grid, Block, Warp, Thread), while the GPU hardware (SMs, Warp Schedulers, CUDA Cores) is responsible for executing that work.

### 2.3 SIMT Execution (Single Instruction, Multiple Threads)

All active threads in a warp execute the same instruction on different data, while maintaining their own registers and thread IDs.

- **No Warp Divergence:** When all 32 threads follow the same execution path, the warp executes efficiently.
- **Warp Divergence:** When threads take different branches of an `if/else`, the GPU executes each path separately, masking inactive threads during each path.

### 3. Host Memory vs Device Memory

In CUDA:
- **Host:** CPU and its system RAM.
- **Device:** GPU and its dedicated VRAM.

They have separate memory spaces connected through PCIe.

- **Separate Pointers:** `malloc()` allocates host memory, while `cudaMalloc()` allocates device memory. The CPU cannot directly dereference a regular device pointer.
- **PCIe Bottleneck:** On an NVIDIA A40, GPU memory bandwidth is approximately 696 GB/s, while PCIe Gen4 x16 provides around 25 GB/s in practice. Therefore, frequent data transfers can significantly reduce performance. Keep data on the GPU across multiple operations whenever possible.

**Basic CUDA Program Lifecycle:**

1. Allocate GPU memory using `cudaMalloc()`.
2. Copy inputs from Host to Device (`cudaMemcpyHostToDevice`).
3. Launch the GPU kernel.
4. Copy results from Device to Host (`cudaMemcpyDeviceToHost`).
5. Free GPU memory using `cudaFree()`.

