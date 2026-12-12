package com.pxaudio.bitwigmcp.handlers;

import com.bitwig.extension.controller.api.*;
import com.google.gson.*;

import com.pxaudio.bitwigmcp.BitwigMCPExtension;

import static com.pxaudio.bitwigmcp.handlers.JsonResponses.successResponse;

/**
 * Handles transport operations: play, stop, record, position.
 */
public class TransportHandler {
    private final BitwigMCPExtension extension;
    private final ControllerHost host;

    public TransportHandler(BitwigMCPExtension extension, ControllerHost host) {
        this.extension = extension;
        this.host = host;
    }

    public JsonElement handle(String action, JsonObject params) {
        switch (action) {
            case "play":
                return play();
            case "stop":
                return stop();
            case "togglePlay":
                return togglePlay();
            case "toggleRecord":
                return toggleRecord();
            case "setPosition":
                return setPosition(params);
            case "disarmAll":
                return disarmAll();
            case "returnToArrangement":
                extension.getTransport().returnToArrangement();
                return successResponse();
            case "getStatus":
                return getStatus();
            default:
                throw new IllegalArgumentException("Unknown transport action: " + action);
        }
    }

    private JsonElement play() {
        extension.getTransport().play();
        return successResponse();
    }

    private JsonElement stop() {
        extension.getTransport().stop();
        return successResponse();
    }

    private JsonElement togglePlay() {
        Transport transport = extension.getTransport();
        if (transport.isPlaying().get()) {
            transport.stop();
        } else {
            transport.play();
        }
        return successResponse();
    }

    private JsonElement toggleRecord() {
        extension.getTransport().isArrangerRecordEnabled().toggle();
        return successResponse();
    }

    private JsonElement setPosition(JsonObject params) {
        if (!params.has("beats")) {
            throw new IllegalArgumentException("Missing 'beats' parameter");
        }

        double beats = params.get("beats").getAsDouble();
        extension.getTransport().setPosition(beats);
        return successResponse();
    }

    /** So arranger recording captures launched clips, not live input on an armed track. */
    private JsonElement disarmAll() {
        TrackBank bank = extension.getTrackBank();
        for (int i = 0; i < bank.getSizeOfBank(); i++) {
            Track track = bank.getItemAt(i);
            if (track.exists().get()) {
                track.arm().set(false);
            }
        }
        return successResponse();
    }

    private JsonElement getStatus() {
        Transport transport = extension.getTransport();

        JsonObject result = new JsonObject();
        result.addProperty("isPlaying", transport.isPlaying().get());
        result.addProperty("isRecording", transport.isArrangerRecordEnabled().get());
        result.addProperty("position", transport.getPosition().get());
        return result;
    }
}
