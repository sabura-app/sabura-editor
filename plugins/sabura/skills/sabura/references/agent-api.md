# Edit a live Sabura board

Use the built-in browser's WebMCP Site tools on the intended Sabura tab. Keep
the tab open. Check its URL, board title and contents. A new tab or reload
starts a different edit session. Never send commands to a guessed tab.

Create objects before referring to them in the same batch. Give new shapes,
connectors and groups unique IDs. Avoid reusing a deleted ID within the batch.
One successful change is one Undo step. A no-op may leave history unchanged.

1. Fetch the current tab's tools each turn and after navigation. In the browser
   API, use `const site = await tab.capabilities.get("webmcp")` and
   `const tools = await site.fetchTools()` where supported. Inspect
   `tools.description()` and use the exact advertised names, including any
   session suffix, with `tools.call(name, input)`. Parse JSON strings once.
   If a handle expires, fetch the tools again and bind calls to the new
   handles. Check the current tool schema before using unfamiliar fields.
2. Call `sabura_read_board` with `{}`. Check success, mode, busy state,
   editToken, selection, viewport and document.objects (keyed by ID).
   For an edit, click **Edit** if in Reading mode and read again. Wait for
   typing, dragging, presenting or saving to end. Never interrupt a gesture.
3. Plan from the latest positions and IDs. Send one logical change as one
   `sabura_edit_board` request with a unique requestId, the exact editToken
   as expectedEditToken and an array of [commands](commands.md). Example
   for a board containing an object named api, using the current snapshot:

   ```js
   const request = {
     requestId: "rename-api-01",
     expectedEditToken: snapshot.editToken,
     commands: [{ type: "set_text", id: "api", text: "Checkout API" }]
   };
   ```

4. Check success, changed and affected IDs. Read again and verify the requested
   change and the user's edits. Inspect the rendered result as described below.
   Leave edits in memory.
5. On explicit Undo or Redo, read first. Call `sabura_undo` or `sabura_redo`
   with requestId and expectedEditToken only. History is shared with the user.
   Verify the result. Never undo intervening human work to recover from an error.

## Images

WebMCP omits raster bytes from reads. When `rasterDataOmitted` or
`asset.dataOmitted` is set, never serialize that snapshot as a board or
copy its assets into a new document. Preserve existing asset IDs and edit
the image in place. For a complete file, use Save Copy on request.

For `create_image`, use authorized raster data, the actual MIME type and
intrinsic dimensions. Supply a fresh image object ID and a fresh asset ID
with `object.assetId` matching `asset.id`. A path or URL cannot replace the
image bytes. Keep image data out of logs. For picker-based import, follow
the [interaction recipes](interactions.md). Verify the image and crop visually.

## Check the result

After a move, resize, group change or history operation, inspect
`affected.renderAffected` when available. It includes connectors whose
endpoints moved even if their own records stayed the same. Check the endpoint
IDs and trace the arrows visually. Look for clipped labels, arrowheads on
the wrong edge and bends that cross other shapes. Preserve the user's layout
when correcting a route.

Use `sabura_focus_objects` with `{"ids":["api"],"padding":80}` for a detail
and `sabura_fit_board` with `{}` for an overview. These change only the view.
Use the presentation controls instead when presenting.

## Conflicts and unavailable tools

- STALE_EDIT: reread the board and reconcile before issuing a new request ID.
  If a removed or changed target makes the request ambiguous, ask the user.
- EDITOR_BUSY or NOT_EDITABLE: wait for the real condition to clear and reread.
- Validation failure: inspect `commandIndex` and `path`, correct the command
  and send the revised batch with a new request ID. For REQUEST_ID_REUSE,
  check what ran before deciding whether a new edit is needed.
- Cancellation, tool failure or uncertain edit result: inspect the board first.
  Cancellation after execution starts does not guarantee rollback. Respect
  user cancellation. Retry only an identical, still-authorized request
  in the same session while it is in the 64-request cache. Never
  replay blindly after a reload or reuse an ID with changed arguments.
- If Site tools are unavailable, keep the tab intact. For a supported UI
  action, inspect the selection, use the visible controls and verify the
  effect. Recheck the [wheel](wheel.md) after selection changes. Never use
  read-only browser evaluation to mutate a board. If you cannot complete
  the edit safely, explain the limitation and ask for the latest Save Copy
  download before file-based follow-up. Never substitute an older disk version.

## Save Copy

Only on explicit request, call `sabura_save_copy` once with `{}` or click
**Save Copy** once. If supported, start watching for a browser download before
the action. The editor requests a new download and never updates the original.
The result includes a suggested filename and revisionId. A download request
with deliveryConfirmed false is not proof of delivery. Use the actual download
path and the bundled reader to verify the revision and changes. If canceled,
blocked or inaccessible, report what you could confirm, keep the tab open and
do not trigger a duplicate download.
