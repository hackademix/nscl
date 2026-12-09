
/*
 * NoScript Commons Library
 * Reusable building blocks for cross-browser security/privacy WebExtensions.
 * Copyright (C) 2020-2026 Giorgio Maone <https://maone.net>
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

// depends on /nscl/main/Worlds.js
// depends on /nscl/main/Worlds.main.js

"use strict";
{
  const {console, cloneInto, patchWindow} = Worlds.main;

  function modifyWindow(scope, {port, xray}) {
    console.debug("WebGLHook patching", scope); // DEV_ONLY

    const { apply } = Reflect;
    const { setPrototypeOf } = Object;

    const unwrappedScope = xray.unwrap(scope);

    for (const canvas of ["HTMLCanvasElement", "OffscreenCanvas"]) {
      if (!(canvas in scope)) continue;

      // CAVEAT:
      // we must use the X-Ray wrapper from window/globalThis for instanceof,
      // but proxy the wrapped getContext method from unprivileged scope, see
      // https://forums.informaction.com/viewtopic.php?p=104382

      const CanvasClass = unwrappedScope[canvas];
      const getContext = xray.getSafeMethod(scope[canvas].prototype, "getContext");

      const MAX_CONSECUTIVE = 20;
      let consecutive = 0;
      let lastTime = 0;
      let panic = false;

      // Capture the intrinsics and methods used by the handler, which may
      // execute after page code has had an opportunity to tamper with them.

      const regexpExec = RegExp.prototype.exec;
      const dateNow = Date.now;
      const webglPattern = /webg/i; // (webgl2?|webgpu)
      const portPostMessage = port.postMessage;
      const documentRef = unwrappedScope.document;
      const documentContains = documentRef?.contains;

      // Brand check canvases by calling their native width getter
      // to avoid prototype tampering pitfalls
      const canvasWidthGetter =
        Object.getOwnPropertyDescriptor(CanvasClass.prototype, "width").get;
      const isCanvas = canvas => {
        try {
          apply(canvasWidthGetter, canvas, []);
          return true;
        } catch (e) {
          return false;
        }
      };

      const handler = cloneInto({
        apply: function(targetObj, thisArg, argumentsList) {
          console.debug(`WebGLHook called from ${new Error().stack}, ${thisArg}, ${canvas}, ${canvas?.parentElement}`); // DEV_ONLY
          if (isCanvas(thisArg) &&
            // coerce once if needed
            argumentsList.length &&
            (argumentsList[0] = `${argumentsList[0]}`) &&
            apply(regexpExec, webglPattern, [argumentsList[0]]) !== null
          ) {
            if (panic) {
              return null;
            }

            const target =
              canvas === "HTMLCanvasElement" &&
              apply(documentContains, documentRef, [thisArg])
                ? thisArg
                : scope;

            const t = apply(dateNow, Date, []);

            if (t - lastTime < 5 && consecutive++ > MAX_CONSECUTIVE) {
              panic = true;
              apply(portPostMessage, port, ["panic"]);
            } else {
              apply(portPostMessage, port, ["notify", target]);
              lastTime = t;
            }

            return null;
          }

          return apply(getContext, thisArg, argumentsList);
        }
      }, scope, {cloneFunctions: true});
      // The cloned handler is a page object: prevent traps inherited from the page's Object.prototype.
      setPrototypeOf(xray.unwrap(handler), null);

      const proxy = new scope.Proxy(getContext, handler);
      scope[canvas].prototype.getContext = proxy;
    }
  }

  Worlds.connect("WebGLHook.main", {
    onMessage(msg, {port}) {
      console.debug("WebGLHook received message", msg); // DEV_ONLY
      switch(msg) {
        case "patchWindow":
          patchWindow(modifyWindow, {port});
          break;
      }
    }
  });
}
