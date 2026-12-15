# Edit a live Sabura board

Use the built-in browser's WebMCP Site tools on the intended Sabura tab. Keep
the tab open. Check its URL, board title and contents. A new tab or reload
starts a different edit session. Never send commands to a guessed tab.

1. Fetch the current tab's tools each turn and after navigation. In the browser
   API, use `const site = await tab.capabilities.get("webmcp")` and
   `const tools = await site.fetchTools()` where supported. Inspect
   `tools.description()` and use the exact advertised names, including any
   session suffix, with `tools.call(name, input)`. Parse JSON strings once.
2. Call `sabura_read_board` with `{}`. Check success, mode, busy state,
   editToken and document.objects (keyed by ID). Raster bytes can be omitted.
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

4. Check success and affected IDs. Read again and verify the requested change
   and the user's edits. Use `sabura_focus_objects` with `{"ids":["api"]}` or
   `sabura_fit_board` with `{}` when useful. Leave edits in memory.
5. On explicit Undo or Redo, read first. Call `sabura_undo` or `sabura_redo`
   with requestId and expectedEditToken only. History is shared with the user.
   Verify the result. Never undo intervening human work to recover from an error.

## Conflicts and unavailable tools

- STALE_EDIT: reread the board and reconcile before issuing a new request ID.
  If a removed or changed target makes the request ambiguous, ask the user.
- EDITOR_BUSY or NOT_EDITABLE: wait for the real condition to clear and reread.
- Uncertain edit result: inspect the board first. Only retry an identical
  request in the same session while it is in the 64-request cache. Never
  replay blindly after a reload or reuse an ID with changed arguments.
- If tools are unavailable, explain the limitation and keep the tab intact.
  Ask for the latest Save Copy download before file-based follow-up work.
  Never substitute the earlier disk version or discard unsaved changes.

## Save Copy

Only on explicit request, call `sabura_save_copy` once with `{}` or click
**Save Copy** once. If supported, start watching for a browser download before
the action. The editor requests a new download and never updates the original.
The result includes a suggested filename and revisionId. A download request
with deliveryConfirmed false is not proof of delivery. Use the actual download
path and the bundled reader to verify the revision and changes. If canceled,
blocked or inaccessible, report what you could confirm, keep the tab open and
do not trigger a duplicate download.
