---
title: "CUDA Fundamentals: Threads, Blocks, Grids and the Hardware Underneath"
description: "Your GPU Has 10,752 Cores and Can Still Lose to One CPU Core"
date: 2026-12-17
category: "Cuda"
tags: []
draft: true
---

If you are new to GPUs, it is tempting to jump straight into the syntax: `<<<blocks, threads>>>`, `cudaMalloc`, `threadIdx.x`. That works for a day, and then everything starts to feel arbitrary. Questions like these come up:

- Why does a small GPU kernel run slower than a plain C++ loop?
- Why 32 threads in a warp?
- Why does dereferencing a GPU pointer crash your program?

This post builds the picture from the hardware up, so the syntax makes sense. All numbers use the **NVIDIA A40** as the example.

## Why GPUs exist

Every chip has a limited number of transistors. The main design decision is how to spend them.

- **A CPU makes a single thread fast.** It spends many transistors on large caches (L1, L2, L3), branch prediction and out-of-order execution, so one thread keeps running instead of waiting for slow main memory.
- **A GPU runs thousands of threads at once.** It spends fewer transistors on control logic and more on arithmetic units. When one group of threads (a warp) waits for memory, the hardware switches to another ready warp, with no software involved.

| Property | CPU | GPU (NVIDIA A40) |
|---|---|---|
| Primary goal | Minimize single-thread latency | Maximize parallel throughput |
| Cores | ≈ 8 to 64 complex cores | 84 SMs (10,752 FP32 CUDA cores) |
| Context switch | OS-managed (thousands of cycles) | Hardware warp switch (~1 cycle) |
| Memory bandwidth | ≈ 40 to 100 GB/s (DDR4/DDR5) | ≈ 696 GB/s (48 GB GDDR6) |
| Best workload | Branchy, sequential, small tasks | Regular, data-parallel, large tasks |

![CPU vs GPU: transistor budget, latency hiding, and small vs large workloads](/uploads/image-4.png)

## How CPUs and GPUs hide memory latency

A trip to main memory takes hundreds of cycles. Both chips try to keep working during that wait, in different ways.

**CPU: find other work inside the same thread.**

```c
int a = arr[0];  // needs memory, slow
int b = 10 + 20; // independent
int c = a + b;   // needs a
```

Instead of waiting for `a`, out-of-order execution computes `b` first.

**GPU: switch to another warp.** Suppose an SM has four resident warps:

1. Warp 1 requests data from global memory and stalls.
2. The scheduler picks another ready warp, say Warp 2, and runs it.
3. If Warp 2 also stalls, it picks Warp 3 or Warp 4.
4. When Warp 1's data arrives, Warp 1 is ready to run again.

This is called <mark>latency hiding through multithreading</mark>. It only works when the SM has enough ready warps to choose from.

## Why a small kernel loses to one CPU core

Starting a kernel costs about 5 µs before any work happens, and copying data over PCIe costs more (see [host and device memory](#host-and-device-memory)).

- **1,000 floats:** the CPU finishes in about 0.5 µs. The GPU spends ~5 µs just launching, and most of the 84 SMs sit empty. The CPU wins.
- **10,000,000 floats:** the CPU needs about 4 ms. The GPU needs ~5 µs to launch plus ~200 µs of work. The GPU wins by about 20×.

A GPU pays off only when there is enough work to fill it.

## Inside the GPU: Streaming Multiprocessors

A GPU is not one giant processor. It is many smaller, identical processors called **<mark>Streaming Multiprocessors (SMs)</mark>**. The A40 has 84 of them.

Each SM contains:

- **4 partitions**, each with its own **warp scheduler** that picks a ready warp (32 threads) every cycle.
- **128 CUDA cores**, 32 per partition. These are the math units: 84 × 128 = 10,752 on an A40.
- **A large register file (256 KB)** that holds the variables of every resident thread. Because nothing has to be saved or restored, switching warps takes about one cycle.
- **Shared memory / L1 cache**: small, fast on-chip memory that only threads on that SM can see.

![Inside an A40 SM: 4 partitions, register files, CUDA cores and shared memory](/uploads/image-10.png)

Three practical rules follow from this:

- **A block runs on one SM and never moves.** That is why threads in a block can share `__shared__` memory and wait for each other with `__syncthreads()`.
- **Blocks run in any order, and one SM can hold several blocks at once.** Because blocks are independent, the same program runs on an 8-SM laptop GPU and an 84-SM A40.
- **Launching fewer blocks than SMs wastes the chip.** Launch 10 blocks on an A40 and 74 SMs sit idle.

You can watch the scheduler spread your blocks across SMs by reading the `%smid` register:

```cpp mark={3}
__device__ unsigned int get_smid() {
    unsigned int smid;
    asm("mov.u32 %0, %%smid;" : "=r"(smid));
    return smid;
}

__global__ void showBlocks() {
    if (threadIdx.x == 0)
        printf("Block %d ran on SM %u\n", blockIdx.x, get_smid());
}

// showBlocks<<<16, 32>>>(); cudaDeviceSynchronize();
```

Run it twice and the blocks land on different SMs, in a different order.

## Are cores and threads the same?

**No.**

- **A CUDA core is hardware:** a physical math unit. The A40 has a fixed 10,752 of them.
- **A thread is software:** one run of your kernel, with its own index and its own registers. You can launch millions, far more than there are cores.
- **How they connect:** threads take turns on the cores in groups of 32 (warps). Think of cores as desks and threads as students taking turns at them.

## How software maps to hardware

When you launch a kernel, you organize the work as a **grid** of **blocks**, and each block contains **threads**. The hardware runs threads in fixed groups of 32 called **warps**.

```mermaid
flowchart LR
    subgraph SW["CUDA software"]
        G["Grid<br/>(one kernel launch)"]
        B["Block<br/>(e.g., 256 threads)"]
        W["Warp<br/>(32 consecutive threads)"]
        T["Thread<br/>(one element of work)"]
    end

    subgraph HW["NVIDIA A40 hardware"]
        GPU["Entire GPU<br/>(84 SMs)"]
        SM["One SM<br/>(the block stays here)"]
        PART["One SM partition<br/>(warp scheduler)"]
        CORE["CUDA core lane"]
    end

    G -->|"runs on"| GPU
    B -->|"assigned whole to"| SM
    W -->|"scheduled by"| PART
    T -->|"executes on"| CORE

    style SW fill:#e8e5ff,stroke:#777
    style HW fill:#e3f8e5,stroke:#777
```

### Example: myKernel<<<4, 256>>>

```cpp
myKernel<<<4, 256>>>();
```

This launches 4 blocks of 256 threads, 1,024 threads in total.

$$\text{Warps per block} = \frac{256}{32} = 8 \qquad \text{Total warps} = 4 \times 8 = 32$$

The GPU gives each block to one SM, and that SM's warp schedulers run its 8 warps.

### How a 256-thread block fits on a 128-core SM

- **128 cores is what runs per cycle, not the limit.** The 4 schedulers issue 4 warps (128 threads) each cycle.
- **One SM can keep 48 warps (1,536 threads) resident**, 12 per partition, all held in the register file.
- **A 256-thread block is 8 warps**, so 2 warps per partition.
- **Up to 6 such blocks fit on one SM** (1,536 / 256), if registers and shared memory don't run out first.
- **Why have more warps than cores?** When Warp 0 waits ~400 cycles for memory, its partition switches to Warp 4 on the same 32 cores, so the hardware stays busy.

## Finding your thread's element

Every thread runs the same kernel code, so each one must work out which element is its own. For a 1D grid:

```cpp
int i = blockIdx.x * blockDim.x + threadIdx.x;
```

- `blockIdx.x`: which block this thread is in.
- `blockDim.x`: how many threads each block has.
- `threadIdx.x`: this thread's position inside its block.

![Global thread index: blocks of 4 threads covering 10 elements](/uploads/cuda-thread-index.png)

The number of blocks is rounded up so that every element gets a thread, so the last block usually has extra threads. Always guard with `if (i < n)`.

## Warps and SIMT

All 32 threads in a warp run **the same instruction at the same time**, each on its own data and with its own registers. NVIDIA calls this **SIMT** (Single Instruction, Multiple Threads).

**Why 32?** It is a fixed hardware design choice. One instruction drives the 32 lanes of a partition, so the cost of fetching and decoding it is shared by 32 threads. In practice, choose block sizes that are multiples of 32, or part of a warp goes unused.

**Warp divergence:** when threads in one warp take different sides of an `if/else`, the warp runs both sides one after the other, switching off the threads that didn't take each side.

![Warp divergence: threads 0–15 run A, then threads 16–31 run B](/uploads/cuda-warp-divergence.png)

Divergence only happens inside a warp. Different warps taking different branches costs nothing extra.

## Host and device memory

- **Host:** the CPU and its system RAM.
- **Device:** the GPU and its own VRAM.

They have **separate memory spaces**, connected over PCIe.

![Host and device memory connected by PCIe, and the five steps of a CUDA program](/uploads/cuda-host-device.png)

![Gemini Generated Image cc9bb77d0ef97e5f](/uploads/gemini-generated-image-cc9bb77d0ef97e5f.png)


- **Separate pointers:** `malloc()` gives host memory and `cudaMalloc()` gives device memory. A device pointer holds a GPU address that means nothing to the CPU, so dereferencing it on the CPU crashes or reads garbage.
- **PCIe is the bottleneck:** the A40 reads its own memory at ~696 GB/s, but PCIe Gen4 x16 moves only ~25 GB/s in practice. Keep data on the GPU across several kernels instead of copying back and forth.

Putting it all together, here is a complete vector addition:

```cpp title="vector_add.cu" mark={2-3,17}
__global__ void add(const float* a, const float* b, float* c, int n) {
    int i = blockIdx.x * blockDim.x + threadIdx.x;
    if (i < n) c[i] = a[i] + b[i];
}

int main() {
    const int n = 1 << 20;
    const size_t bytes = n * sizeof(float);
    std::vector<float> a(n, 1.0f), b(n, 2.0f), c(n);

    float *d_a, *d_b, *d_c;                                   // 1. allocate on the GPU
    cudaMalloc(&d_a, bytes); cudaMalloc(&d_b, bytes); cudaMalloc(&d_c, bytes);
    cudaMemcpy(d_a, a.data(), bytes, cudaMemcpyHostToDevice); // 2. copy inputs over
    cudaMemcpy(d_b, b.data(), bytes, cudaMemcpyHostToDevice);

    const int threads = 256, blocks = (n + threads - 1) / threads;
    add<<<blocks, threads>>>(d_a, d_b, d_c, n);               // 3. launch

    cudaMemcpy(c.data(), d_c, bytes, cudaMemcpyDeviceToHost); // 4. copy results back (waits for the kernel)
    cudaFree(d_a); cudaFree(d_b); cudaFree(d_c);              // 5. free GPU memory
}
```

Real code should also check the error returned by every CUDA call.

## Back to the three questions

- **Why does a small kernel lose to a C++ loop?** Launch and copy overheads are bigger than the work, and most SMs sit empty.
- **Why 32 threads in a warp?** One instruction drives 32 hardware lanes at once, so 32 threads share each instruction.
- **Why does dereferencing a GPU pointer crash?** Host and device have separate memory, and a device address means nothing to the CPU.
