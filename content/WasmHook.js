/*
 * NoScript Commons Library
 * Reusable building blocks for cross-browser security/privacy WebExtensions.
 * Copyright (C) 2020-2025 Giorgio Maone <https://maone.net>
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License along with
 * this program. If not, see <https://www.gnu.org/licenses/>.
 */

// depends on nscl/content/Worlds.js
// depends on nscl/content/patchWorkers.js

"use strict";
ns.on("capabilities", event => {
  debug(`WasmHook on ${document.URL} ${document.readyState} ${document.documentElement?.innerHTML}`, ns.capabilities); // DEV_ONLY
  if (!ns.canScript || ns.allows("wasm") ||
      !("WebAssembly" in globalThis)) {
    debug(`WasmHook bailing out, no need to block WebAssembly  on ${document.URL}.`); // DEV_ONLY
    // connect anyway to correctly end worlds
    Worlds.connect("WasmHook");
    return;
  }

  const notify = () => {
    let request = {
      id: "noscript-wasm",
      type: "wasm",
      url: document.URL,
      documentUrl: document.URL,
      embeddingDocument: true,
      offscreen: true,
    };
    seen.record({policyType: "wasm", request, allowed: false});
    notifyPage();
    try {
      PlaceHolder.create("wasm", request).replace();
    } catch (e) {
      error(e);
    }
  }

  Worlds.connect("WasmHook", {
    onConnect(port) {
      debug(`WasmHook connected, sending patchWindow`); // DEV_ONLY
      port.postMessage("patchWindow");
    },
    onMessage: m => {
      switch(m) {
        case "notify":
          notify();
        break;
      }
    },
  });

  debug(`WasmHook installed on window ${document.URL}.`);

  try {
    const channelID = `wasmHook:${globalThis.location?.href}:${uuid()}`;
    try {
      const bc = new BroadcastChannel(channelID);
      bc.onmessage = notify;
    } catch (e) {
      console.error(e, `Cannot use BroadCastChannel ${channelID} - but we're fine.`); // DEV_ONLY
    }

    const workersPatch = () => {
      console.debug("Installing WasmHook", globalThis, globalThis.location?.href); // DEV_ONLY

      Reflect.deleteProperty(globalThis, "WebAssembly");
      console.debug("WasmHook deleted WebAssembly", globalThis, globalThis.WebAssembly, globalThis.location?.href); // DEV_ONLY

      if (!globalThis.addEventListener) {
        // Worklet, no way to monitor, bailout
        return;
      }

      // Capture intrinsics and methods used by the asynchronous handlers.
      const { apply } = Reflect;
      const { test: regexpTest } = RegExp.prototype;
      const wasmPattern = /\bWebAssembly\b/;
      const { getOwnPropertyDescriptor } = Object;
      const errorMessageGetter =
        getOwnPropertyDescriptor(ErrorEvent.prototype, "message").get;
      const rejectionReasonGetter =
        getOwnPropertyDescriptor(PromiseRejectionEvent.prototype, "reason").get;
      const { BroadcastChannel } = globalThis;
      const { postMessage, close } = BroadcastChannel.prototype;
      const { error, log } = console;

      for (const event of ["error", "unhandledrejection", "rejectionhandled"]) {
        addEventListener(event, e => {
          apply(error, console, [
            e, "Error handler", e.reason, e.message, e.reason?.message, e.isTrusted
          ]);

          if (!e.isTrusted) return;

          let message;
          try {
            if (event === "error") {
              message = apply(errorMessageGetter, e, []);
            } else {
              const reason = apply(rejectionReasonGetter, e, []);
              message = reason?.message;
            }

            if (!apply(regexpTest, wasmPattern, [`${message}`])) return;
          } catch (_) {
            return;
          }

          try {
            const bc = new BroadcastChannel(channelID);
            apply(postMessage, bc, [{}]);
            apply(close, bc, []);
          } catch (e) {
            console.error(e, `Cannot use BroadCastChannel ${channelID} - but we're fine.`); // DEV_ONLY
          }
        }, true);
      }
    };

    patchWorkers(`(${workersPatch})()`.replace(/\bchannelID\b/g, JSON.stringify(channelID)));
    debug(`WasmHook ready for workers spawned by ${document.URL}.`); // DEV_ONLY
  } catch(e) {
    error(e);
  }
});
