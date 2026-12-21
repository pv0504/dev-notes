---
title: "NVIDIA GPU Models: Which GPU Is Built for What?"
description: "Why an H100, an RTX 5090 and a Jetson are good at different things"
date: 2026-12-18
category: "Cuda"
tags: []
draft: true
---

An H100 costs as much as a car. An RTX 5090 is a gaming card. A Jetson fits inside a robot. All three run CUDA, so why do they exist side by side?

Because each one spends its silicon on different work. Once you know three terms, the whole NVIDIA lineup makes sense.

## Three terms first

**FP32 and FP64.** These are `float` and `double` in C++:

| Type | C++ | Size | Precision |
|---|---|---|---|
| FP32 (single precision) | `float` | 4 bytes | about 7 digits |
| FP64 (double precision) | `double` | 8 bytes | about 15–16 digits |

Graphics and AI are happy with FP32 or less. Scientific simulations (weather, physics, chemistry) often need FP64, because tiny rounding errors add up over millions of steps.

**HPC.** High-Performance Computing: large scientific simulations. HPC usually means "needs a lot of FP64".

**Tensor Cores.** Special units that do one job: multiply small matrices, as in $$C = A \times B$$. Neural networks are mostly matrix multiplications, so Tensor Cores make AI much faster. They sit next to the normal CUDA cores; they don't replace them.

| CUDA cores | Tensor Cores |
|---|---|
| Any arithmetic | Matrix multiply only |
| Every CUDA kernel uses them | Mostly AI and linear algebra |

> [!NOTE]
> Every GPU makes a trade-off. Silicon spent on FP64 is silicon not spent on AI or graphics. That single choice explains most of the differences below.

## Data-center GPUs

### One module: CPU and GPU together

The biggest systems put an NVIDIA CPU (Grace, based on Arm) and a GPU (Hopper) in one module:

![NVIDIA Grace Hopper Superchip: Grace CPU and Hopper GPU joined by NVLink-C2C](/uploads/image-11.webp)
*Image: NVIDIA*

Read the figure from the middle out:

- **Grace CPU** runs the general-purpose code and has its own large memory (LPDDR5X).
- **Hopper GPU** does the parallel work and has its own fast memory (HBM3).
- **NVLink-C2C** joins them at 900 GB/s.

### PCIe vs NVLink

A normal graphics card talks to the CPU through **PCIe**, the slot on the motherboard. It is general-purpose and everywhere, but slow compared with GPU memory.

**NVLink** is NVIDIA's own connection, built only to move data between GPUs, or between an NVIDIA CPU and GPU.

| | PCIe 5.0 (x16 slot) | NVLink (one H100) |
|---|---|---|
| Bandwidth | about 128 GB/s | 900 GB/s |
| Connects | anything to the CPU | GPU to GPU, or Grace to GPU |

This matters when one GPU is not enough. Data-center boards put eight GPUs together and connect all of them with NVLink, so they can work on one huge model:

![Eight H200 GPUs on one NVIDIA HGX board](/uploads/gpu-hgx-h200.jpg)
*Image: NVIDIA*

### Ada Lovelace (L4, L40S): AI inference and graphics

![NVIDIA L40S](/uploads/image-12.png)
*Image: NVIDIA*

Built for running trained AI models (inference), video and graphics, including virtual desktops: a company runs 1,000 employee desktops on servers instead of 1,000 workstations.

They have Tensor Cores but **weak FP64**, so they are the wrong choice for scientific simulation.

### Hopper (H100, H200): AI *and* science

![NVIDIA H100](/uploads/gpu-h100.jpg)
*Image: NVIDIA*

Hopper keeps strong FP64 while adding powerful Tensor Cores, so one GPU serves both AI and HPC.

| | H100 SXM | H200 SXM |
|---|---|---|
| FP64 | 34 TFLOPS | same chip |
| FP64 on Tensor Cores | 67 TFLOPS | same chip |
| Memory | 80 GB HBM3 | 141 GB HBM3e |
| Memory bandwidth | 3.35 TB/s | 4.8 TB/s |

The H200 is the same chip with more and faster memory, which helps with very large models.

### Blackwell (B200, B300): AI first

![NVIDIA B300 (Blackwell Ultra)](/uploads/image-13.webp)
*Image: NVIDIA*

Blackwell aims at training and serving large language models. Its Tensor Cores add **FP4**, a 4-bit format. Smaller numbers mean more operations per second, less memory and less power, and AI models usually tolerate the lost precision.

The B300 goes further: it gives up most of its FP64 speed to make room for AI. Two GPUs of the same generation can make different trade-offs, so always check the specific model.

## Gaming GPUs (GeForce RTX 50 series)

![NVIDIA GeForce RTX 5090](/uploads/gpu-rtx-5090.jpg)
*Image: NVIDIA*

Gaming cards such as the RTX 5060 to 5090 have:

- **Strong FP32**, for the millions of position, lighting and colour calculations in each frame.
- **RT cores** for ray tracing: realistic reflections, shadows and light.
- **Tensor Cores** for AI features such as DLSS, which upscales frames.
- **Weak FP64**. They can run `double`, just much more slowly.

That makes them a poor fit for scientific simulation, but **a great, affordable way to learn CUDA**. Kernels you write on one also run on an H100.

## Embedded GPUs (Jetson Thor)

![NVIDIA Jetson AGX Thor developer kit and module](/uploads/gpu-jetson-thor.jpg)
*Image: NVIDIA*

An embedded computer lives inside a bigger device: a robot, a car or a smart camera. Power, size and heat are strict limits.

Jetson Thor puts an Arm CPU and a Blackwell GPU on one small module:

| | Jetson T4000 | Jetson T5000 |
|---|---|---|
| Memory | 64 GB LPDDR5X | 128 GB LPDDR5X |
| Memory bandwidth | 273 GB/s | 273 GB/s |
| Power | 40–70 W | 40–130 W |

Unlike a desktop, the CPU and GPU **share the same memory**. A robot's camera image doesn't have to be copied across PCIe before the GPU can look for obstacles in it.

## Compute capability

Every NVIDIA GPU has a **compute capability**: a version number for the features it supports.

| Compute capability | Examples |
|---|---|
| 8.6 | A40 |
| 8.9 | L4, L40S |
| 9.0 | H100, H200 |
| 10.0 | B200 |
| 10.3 | B300 |
| 11.0 | Jetson T4000, T5000 |
| 12.0 | GeForce RTX 5060–5090 |

Two things to remember:

1. **It is not a speed ranking.** A higher number means newer features, not a faster GPU.
2. **One architecture can have several numbers.** B200, Jetson Thor and the RTX 5090 are all Blackwell, with 10.0, 11.0 and 12.0.

When you compile, you tell `nvcc` which compute capability to target, for example `-arch=sm_86` for an A40.

## Summary

| Type | Examples | Good at | Weak at |
|---|---|---|---|
| Data center, AI + HPC | H100, H200 | AI and FP64 science | price |
| Data center, AI | B200, B300 | Large AI models | FP64 (B300) |
| Inference and graphics | L4, L40S | Inference, video, virtual desktops | FP64 |
| Gaming | RTX 5060–5090 | Graphics, AI, learning CUDA | FP64 |
| Embedded | Jetson Thor | Robots, low power | Raw speed |

More AI power does not mean more scientific power. That is why NVIDIA sells different GPUs for different work.

**Sources:** [CUDA GPU compute capability list](https://developer.nvidia.com/cuda-gpus), [H100](https://www.nvidia.com/en-us/data-center/h100/), [H200](https://www.nvidia.com/en-us/data-center/h200/), [L40S](https://www.nvidia.com/en-us/data-center/l40s/), [Jetson Thor](https://www.nvidia.com/en-us/autonomous-machines/embedded-systems/jetson-thor/).
