package com.pxaudio.bitwigmcp.handlers;

import com.bitwig.extension.controller.api.*;
import com.google.gson.*;

import com.pxaudio.bitwigmcp.BitwigMCPExtension;

/**
 * Handles project-level operations: BPM, time signature, project info.
 */
public class ProjectHandler {
    private final BitwigMCPExtension extension;
    private final ControllerHost host;

    public ProjectHandler(BitwigMCPExtension extension, ControllerHost host) {
        this.extension = extension;
        this.host = host;
    }

    public JsonElement handle(String action, JsonObject params) {
        switch (action) {
            case "getInfo":
                return getProjectInfo();
            case "save":
                return saveProject();
            case "listActions":
                return listActions();
            case "masterRecording":
                return masterRecording(params);
            default:
                throw new IllegalArgumentException("Unknown project action: " + action);
        }
    }

    /**
     * Invoke Bitwig's own "Save" action (public Controller API, the same one Ctrl+S runs).
     * The API gives no completion signal, so this reports that the save was requested,
     * not that it finished. A project that was never saved has no file yet, and Bitwig
     * then opens its Save As dialog instead.
     */
    private JsonElement saveProject() {
        Action save = extension.getApplication().getAction("Save");
        if (save == null) {
            throw new IllegalStateException("This Bitwig version has no 'Save' action");
        }
        save.invoke();

        JsonObject result = new JsonObject();
        result.addProperty("success", true);
        result.addProperty("requested", true);
        return result;
    }

    /**
     * Start or stop Bitwig's Master Recording (records the main output to an audio file,
     * in real time) through its public actions. Only these two actions are reachable here.
     *
     * @param params: action = "start" | "stop"
     */
    private JsonElement masterRecording(JsonObject params) {
        String what = params.has("action") ? params.get("action").getAsString() : "";
        String actionId;
        switch (what) {
            case "start":
                actionId = "start_master_recording";
                break;
            case "stop":
                actionId = "stop_master_recording";
                break;
            default:
                throw new IllegalArgumentException("masterRecording action must be 'start' or 'stop'");
        }
        Action action = extension.getApplication().getAction(actionId);
        if (action == null) {
            throw new IllegalStateException("This Bitwig version has no '" + actionId + "' action");
        }
        action.invoke();

        JsonObject result = new JsonObject();
        result.addProperty("success", true);
        result.addProperty("requested", what);
        return result;
    }

    /** Read-only: every action Bitwig's public API exposes (id, name, category). */
    private JsonElement listActions() {
        JsonArray actions = new JsonArray();
        for (Action action : extension.getApplication().getActions()) {
            JsonObject entry = new JsonObject();
            entry.addProperty("id", action.getId());
            entry.addProperty("name", action.getName());
            ActionCategory category = action.getCategory();
            entry.addProperty("category", category == null ? "" : category.getName());
            actions.add(entry);
        }

        JsonObject result = new JsonObject();
        result.addProperty("count", actions.size());
        result.add("actions", actions);
        return result;
    }

    private JsonElement getProjectInfo() {
        Transport transport = extension.getTransport();

        JsonObject result = new JsonObject();
        // Bitwig tempo is normalized 0-1, representing 20-666 BPM
        double normalizedTempo = transport.tempo().get();
        double bpm = 20.0 + normalizedTempo * (666.0 - 20.0);
        result.addProperty("bpm", bpm);
        result.addProperty("timeSignature", transport.timeSignature().get());
        result.addProperty("isPlaying", transport.isPlaying().get());
        result.addProperty("isRecording", transport.isArrangerRecordEnabled().get());
        result.addProperty("playbackPosition", transport.getPosition().get());

        return result;
    }
}
