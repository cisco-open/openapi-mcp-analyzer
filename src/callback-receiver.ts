// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

/**
 * Callback Receiver for Spectify Lint Jobs
 * 
 * Manages a registry of pending lint jobs and resolves promises
 * when Spectify POSTs results back via callbackUrl.
 * 
 * Architecture:
 * - BatchManager submits lint job to Spectify with a static callbackUrl
 * - Spectify returns jobId; BatchManager registers awaitCallback(jobId)
 * - Spectify completes the job and POSTs results (including jobId) to the callback URL
 * - This module receives the callback and resolves the pending promise
 * - If a callback arrives before the listener is registered (race), it is buffered
 * - If no callback arrives within timeout, the promise rejects
 * 
 * @module callback-receiver
 */

import { getLogger } from './logger.js';
import type { LintJobResult } from './orchestrator-client.js';

const logger = getLogger('callback');

/** How long to buffer an early callback before discarding it (ms) */
const EARLY_CALLBACK_BUFFER_TTL = 30_000;

interface PendingJob {
  resolve: (result: LintJobResult) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  registeredAt: number;
}

interface BufferedCallback {
  result: LintJobResult;
  receivedAt: number;
  timer: ReturnType<typeof setTimeout>;
}

export class CallbackReceiver {
  private pendingJobs: Map<string, PendingJob> = new Map();
  /** Buffer for callbacks that arrive before awaitCallback is called (race condition) */
  private earlyCallbacks: Map<string, BufferedCallback> = new Map();
  
  /**
   * Register a pending job that will be resolved via callback.
   * Returns a promise that resolves when the callback arrives.
   * 
   * If a callback for this jobId was already buffered (early arrival),
   * the promise resolves immediately.
   */
  awaitCallback(jobId: string, timeoutMs: number): Promise<LintJobResult> {
    // Check if callback already arrived (race condition: Spectify was very fast)
    const buffered = this.earlyCallbacks.get(jobId);
    if (buffered) {
      clearTimeout(buffered.timer);
      this.earlyCallbacks.delete(jobId);
      logger.debug(`Job ${jobId} resolved from early callback buffer (buffered ${Date.now() - buffered.receivedAt}ms ago)`);
      return Promise.resolve(buffered.result);
    }

    return new Promise<LintJobResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingJobs.delete(jobId);
        reject(new Error(`Callback timeout for job ${jobId} after ${timeoutMs / 1000}s`));
      }, timeoutMs);
      
      this.pendingJobs.set(jobId, {
        resolve,
        reject,
        timer,
        registeredAt: Date.now()
      });
    });
  }
  
  /**
   * Handle an incoming callback from Spectify.
   * Called by the HTTP route handler.
   * Returns true if the jobId was pending or buffered, false if discarded.
   */
  handleCallback(jobId: string, result: LintJobResult): boolean {
    // Check if there's a pending listener
    const pending = this.pendingJobs.get(jobId);
    if (pending) {
      clearTimeout(pending.timer);
      this.pendingJobs.delete(jobId);
      pending.resolve(result);
      logger.debug(`Callback received for job ${jobId} (waited ${Date.now() - pending.registeredAt}ms)`);
      return true;
    }
    
    // No listener yet — buffer it (race condition: callback arrived before awaitCallback)
    logger.debug(`Buffering early callback for job ${jobId} (no listener yet)`);
    const timer = setTimeout(() => {
      this.earlyCallbacks.delete(jobId);
      logger.warn(`Discarded buffered callback for job ${jobId} (unclaimed after ${EARLY_CALLBACK_BUFFER_TTL / 1000}s)`);
    }, EARLY_CALLBACK_BUFFER_TTL);
    
    this.earlyCallbacks.set(jobId, {
      result,
      receivedAt: Date.now(),
      timer
    });
    return true;
  }
  
  /**
   * Check if a job is pending a callback.
   */
  hasPending(jobId: string): boolean {
    return this.pendingJobs.has(jobId);
  }

  /**
   * Cancel a pending callback await without rejecting the promise.
   * Used when falling back from callback mode to polling mode.
   * Returns true if the job was pending and cancelled.
   */
  cancelAwait(jobId: string): boolean {
    const pending = this.pendingJobs.get(jobId);
    if (pending) {
      clearTimeout(pending.timer);
      this.pendingJobs.delete(jobId);
      // Reject with a specific sentinel error so the caller knows it was cancelled (not timed out)
      pending.reject(new CallbackCancelledError(jobId));
      return true;
    }
    return false;
  }
  
  /**
   * Get count of pending callbacks.
   */
  get pendingCount(): number {
    return this.pendingJobs.size;
  }
  
  /**
   * Cancel all pending callbacks (used during shutdown).
   */
  cancelAll(): void {
    for (const [jobId, pending] of this.pendingJobs) {
      clearTimeout(pending.timer);
      pending.reject(new Error(`Callback cancelled for job ${jobId} (shutdown)`));
    }
    this.pendingJobs.clear();
    
    for (const [, buffered] of this.earlyCallbacks) {
      clearTimeout(buffered.timer);
    }
    this.earlyCallbacks.clear();
  }
}

/**
 * Sentinel error thrown when a callback await is intentionally cancelled
 * (e.g., to fall back to polling). Callers can check `instanceof` to
 * distinguish this from real timeouts or failures.
 */
export class CallbackCancelledError extends Error {
  constructor(public readonly jobId: string) {
    super(`Callback await cancelled for job ${jobId} (falling back to polling)`);
    this.name = 'CallbackCancelledError';
  }
}
