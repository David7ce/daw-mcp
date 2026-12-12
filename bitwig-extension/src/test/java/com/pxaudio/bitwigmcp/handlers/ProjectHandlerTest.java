package com.pxaudio.bitwigmcp.handlers;

import com.bitwig.extension.controller.api.*;
import com.google.gson.JsonObject;
import com.pxaudio.bitwigmcp.BitwigMCPExtension;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/**
 * Covers ProjectHandler's only real logic: the tempo normalization formula
 * (Bitwig stores tempo as 0-1, representing 20-666 BPM). Everything else is
 * a straight-line field read. Mocked; doesn't touch a running Bitwig
 * instance.
 */
class ProjectHandlerTest {

    private BitwigMCPExtension extension;
    private Transport transport;
    private ProjectHandler handler;

    @BeforeEach
    void setUp() {
        extension = mock(BitwigMCPExtension.class);
        transport = mock(Transport.class);
        when(extension.getTransport()).thenReturn(transport);

        handler = new ProjectHandler(extension, mock(ControllerHost.class));
    }

    private void stubTransport(double normalizedTempo, String timeSignature, boolean isPlaying, boolean isRecording, double position) {
        Parameter tempo = mock(Parameter.class);
        when(tempo.get()).thenReturn(normalizedTempo);
        when(transport.tempo()).thenReturn(tempo);

        TimeSignatureValue sig = mock(TimeSignatureValue.class);
        when(sig.get()).thenReturn(timeSignature);
        when(transport.timeSignature()).thenReturn(sig);

        SettableBooleanValue playing = mock(SettableBooleanValue.class);
        when(playing.get()).thenReturn(isPlaying);
        when(transport.isPlaying()).thenReturn(playing);

        SettableBooleanValue recording = mock(SettableBooleanValue.class);
        when(recording.get()).thenReturn(isRecording);
        when(transport.isArrangerRecordEnabled()).thenReturn(recording);

        SettableBeatTimeValue pos = mock(SettableBeatTimeValue.class);
        when(pos.get()).thenReturn(position);
        when(transport.getPosition()).thenReturn(pos);

        stubProject("untitled", false);
    }

    private void stubProject(String projectName, boolean masterRecording) {
        Application application = mock(Application.class);
        StringValue name = mock(StringValue.class);
        when(name.get()).thenReturn(projectName);
        when(application.projectName()).thenReturn(name);
        when(extension.getApplication()).thenReturn(application);

        MasterRecorder recorder = mock(MasterRecorder.class);
        BooleanValue active = mock(BooleanValue.class);
        when(active.get()).thenReturn(masterRecording);
        when(recorder.isActive()).thenReturn(active);
        when(extension.getMasterRecorder()).thenReturn(recorder);
    }

    @Test
    void getInfo_reportsProjectNameAndMasterRecordingState() {
        stubTransport(0.5, "4/4", false, false, 0.0);
        stubProject("test-mcp", true);

        JsonObject result = handler.handle("getInfo", new JsonObject()).getAsJsonObject();

        assertEquals("test-mcp", result.get("projectName").getAsString());
        assertTrue(result.get("isMasterRecording").getAsBoolean());
    }

    @Test
    void getInfo_convertsNormalizedTempoZeroToTwentyBpm() {
        stubTransport(0.0, "4/4", false, false, 0.0);

        JsonObject result = handler.handle("getInfo", new JsonObject()).getAsJsonObject();

        assertEquals(20.0, result.get("bpm").getAsDouble());
    }

    @Test
    void getInfo_convertsNormalizedTempoOneToSixSixSixBpm() {
        stubTransport(1.0, "4/4", false, false, 0.0);

        JsonObject result = handler.handle("getInfo", new JsonObject()).getAsJsonObject();

        assertEquals(666.0, result.get("bpm").getAsDouble());
    }

    @Test
    void getInfo_convertsNormalizedTempoAtMidpoint() {
        // 0.5 -> halfway between 20 and 666
        stubTransport(0.5, "4/4", true, true, 8.0);

        JsonObject result = handler.handle("getInfo", new JsonObject()).getAsJsonObject();

        assertEquals(343.0, result.get("bpm").getAsDouble());
        assertEquals("4/4", result.get("timeSignature").getAsString());
        assertTrue(result.get("isPlaying").getAsBoolean());
        assertTrue(result.get("isRecording").getAsBoolean());
        assertEquals(8.0, result.get("playbackPosition").getAsDouble());
    }

    @Test
    void unknownAction_throws() {
        assertThrows(IllegalArgumentException.class, () -> handler.handle("bogus", new JsonObject()));
    }

    // --- save ---

    @Test
    void save_invokesTheSaveActionAndReportsItWasRequested() {
        Application application = mock(Application.class);
        Action save = mock(Action.class);
        when(extension.getApplication()).thenReturn(application);
        when(application.getAction("Save")).thenReturn(save);

        JsonObject result = handler.handle("save", new JsonObject()).getAsJsonObject();

        verify(save).invoke();
        assertTrue(result.get("success").getAsBoolean());
        assertTrue(result.get("requested").getAsBoolean());
    }

    @Test
    void save_failsClearlyWhenBitwigHasNoSaveAction() {
        Application application = mock(Application.class);
        when(extension.getApplication()).thenReturn(application);
        when(application.getAction("Save")).thenReturn(null);

        IllegalStateException error = assertThrows(IllegalStateException.class,
                () -> handler.handle("save", new JsonObject()));

        assertTrue(error.getMessage().contains("Save"));
    }

    @Test
    void listActions_returnsIdNameAndCategoryOfEveryAction() {
        Application application = mock(Application.class);
        Action action = mock(Action.class);
        ActionCategory category = mock(ActionCategory.class);
        when(action.getId()).thenReturn("Save");
        when(action.getName()).thenReturn("Save");
        when(action.getCategory()).thenReturn(category);
        when(category.getName()).thenReturn("File");
        when(extension.getApplication()).thenReturn(application);
        when(application.getActions()).thenReturn(new Action[] { action });

        JsonObject result = handler.handle("listActions", new JsonObject()).getAsJsonObject();

        assertEquals(1, result.get("count").getAsInt());
        JsonObject first = result.getAsJsonArray("actions").get(0).getAsJsonObject();
        assertEquals("Save", first.get("id").getAsString());
        assertEquals("File", first.get("category").getAsString());
    }

    @Test
    void masterRecording_startsAndStopsTheRecorder() {
        MasterRecorder recorder = mock(MasterRecorder.class);
        when(extension.getMasterRecorder()).thenReturn(recorder);

        JsonObject startParams = new JsonObject();
        startParams.addProperty("action", "start");
        handler.handle("masterRecording", startParams);
        JsonObject stopParams = new JsonObject();
        stopParams.addProperty("action", "stop");
        handler.handle("masterRecording", stopParams);

        verify(recorder).start();
        verify(recorder).stop();
    }

    @Test
    void masterRecording_rejectsAnyOtherActionWithoutTouchingTheRecorder() {
        MasterRecorder recorder = mock(MasterRecorder.class);
        when(extension.getMasterRecorder()).thenReturn(recorder);
        JsonObject params = new JsonObject();
        params.addProperty("action", "delete");

        assertThrows(IllegalArgumentException.class, () -> handler.handle("masterRecording", params));

        verifyNoInteractions(recorder);
    }
}
