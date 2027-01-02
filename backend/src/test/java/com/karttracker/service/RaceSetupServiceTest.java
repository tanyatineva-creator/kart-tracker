package com.karttracker.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.karttracker.model.RaceSetup;
import com.karttracker.repository.RaceSetupRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.verify;

@ExtendWith(MockitoExtension.class)
class RaceSetupServiceTest {

    @Mock
    private RaceSetupRepository raceSetupRepository;

    @Mock
    private RaceBlueprintService raceBlueprintService;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private RaceSetupService raceSetupService;

    @BeforeEach
    void setUp() {
        raceSetupService = new RaceSetupService(raceSetupRepository, raceBlueprintService, objectMapper);
    }

    @Test
    void savesManualRaceRulesAndConfirmedStartTime() {
        RaceSetup existing = RaceSetup.builder()
                .sessionId("session-1")
                .durationHours(6)
                .blueprintId("keb-2025")
                .categoryOverridesJson("{}")
                .build();
        JsonNode overrides = objectMapper.valueToTree(Map.of(
                "rules", Map.of("minimumPitTimeSeconds", 150),
                "Category", Map.of("mandatoryStops", 3)));
        Instant confirmedStart = Instant.parse("2027-06-01T10:00:00Z");
        when(raceSetupRepository.findById("session-1")).thenReturn(Optional.of(existing));
        when(raceSetupRepository.save(any(RaceSetup.class))).thenAnswer(invocation -> invocation.getArgument(0));

        RaceSetup saved = raceSetupService.update(
                "session-1", 4, overrides, "vratsa", "manual", confirmedStart);

        assertEquals("manual", saved.getBlueprintId());
        assertEquals(4, saved.getDurationHours());
        assertEquals("vratsa", saved.getTrackId());
        assertEquals(confirmedStart, saved.getRaceStartAt());
        assertEquals(overrides, raceSetupService.categoryOverrides(saved));
    }

    @Test
    void rejectsManualDurationsOutsideTheSupportedRange() {
        RaceSetup existing = RaceSetup.builder()
                .sessionId("session-1")
                .durationHours(6)
                .blueprintId("manual")
                .categoryOverridesJson("{}")
                .build();
        when(raceSetupRepository.findById("session-1")).thenReturn(Optional.of(existing));

        assertThrows(IllegalArgumentException.class,
                () -> raceSetupService.update("session-1", 49, null, null, "manual", null));
    }

    @Test
    void selectsKebProfileOnlyForTheKebLiveTimingPage() {
        JsonNode blueprint = objectMapper.valueToTree(Map.of(
                "mandatoryPitStops", Map.of("PRO", 2, "GOLD", 3, "SILVER", 4),
                "stintMinutes", Map.of(
                        "max", 40,
                        "firstStintMax", Map.of("PRO", 30, "GOLD", 30, "SILVER", 30))));
        JsonNode blueprintDocument = objectMapper.valueToTree(Map.of(
                "categories", Map.of(
                        "PRO", Map.of("changeDriverEveryStop", false, "maxConsecutiveStintsPerDriver", 2, "changeKartEveryStop", true),
                        "GOLD", Map.of("changeDriverEveryStop", false, "maxConsecutiveStintsPerDriver", 2, "changeKartEveryStop", true),
                        "SILVER", Map.of("changeDriverEveryStop", true, "maxConsecutiveStintsPerDriver", 1, "changeKartEveryStop", true))));
        when(raceBlueprintService.getRace(6)).thenReturn(blueprint);
        when(raceBlueprintService.getDocument()).thenReturn(blueprintDocument);
        when(raceSetupRepository.save(any(RaceSetup.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));

        RaceSetup manual = raceSetupService.initialize("manual-session", 6, "https://example.com/race");
        RaceSetup keb = raceSetupService.initialize(
                "keb-session", 6, "https://www.apex-timing.com/live-timing/karting-events-bulgaria/");

        assertEquals("manual", manual.getBlueprintId());
        assertEquals("Category",
                raceSetupService.categoryOverrides(manual).path("categories").get(0).asText());
        assertEquals("keb-2025", keb.getBlueprintId());
        assertEquals(List.of("PRO", "GOLD", "SILVER"),
                List.of(
                        raceSetupService.categoryOverrides(keb).path("categories").get(0).asText(),
                        raceSetupService.categoryOverrides(keb).path("categories").get(1).asText(),
                        raceSetupService.categoryOverrides(keb).path("categories").get(2).asText()));
        assertTrue(raceSetupService.categoryOverrides(keb)
                .path("SILVER").path("changeDriverEveryStop").asBoolean());
        assertEquals(1, raceSetupService.categoryOverrides(keb)
                .path("SILVER").path("maxConsecutiveStintsPerDriver").asInt());
        verify(raceBlueprintService).getRace(6);
    }

    @Test
    void refreshesKebDefaultsWhenDurationChangesButKeepsCustomOverrides() throws Exception {
        JsonNode categoryDocument = objectMapper.valueToTree(Map.of(
                "categories", Map.of(
                        "PRO", Map.of("changeDriverEveryStop", false, "maxConsecutiveStintsPerDriver", 2, "changeKartEveryStop", true),
                        "GOLD", Map.of("changeDriverEveryStop", false, "maxConsecutiveStintsPerDriver", 2, "changeKartEveryStop", true),
                        "SILVER", Map.of("changeDriverEveryStop", true, "maxConsecutiveStintsPerDriver", 1, "changeKartEveryStop", true))));
        JsonNode sixHourRace = objectMapper.valueToTree(Map.of(
                "mandatoryPitStops", Map.of("PRO", 13, "GOLD", 15, "SILVER", 16),
                "stintMinutes", Map.of(
                        "max", 40,
                        "firstStintMax", Map.of("PRO", 40, "GOLD", 35, "SILVER", 30))));
        JsonNode threeHourRace = objectMapper.valueToTree(Map.of(
                "mandatoryPitStops", Map.of("PRO", 9, "GOLD", 10, "SILVER", 11),
                "stintMinutes", Map.of("max", 25)));
        JsonNode oldOverrides = objectMapper.valueToTree(Map.of(
                "categories", List.of("PRO", "GOLD", "SILVER"),
                "PRO", Map.of(
                        "mandatoryStops", 99, "maxStintMinutes", 40, "firstStintMaxMinutes", 40,
                        "changeDriverEveryStop", false, "maxConsecutiveStintsPerDriver", 2, "changeKartEveryStop", true),
                "GOLD", Map.of(
                        "mandatoryStops", 15, "maxStintMinutes", 40, "firstStintMaxMinutes", 35,
                        "changeDriverEveryStop", false, "maxConsecutiveStintsPerDriver", 2, "changeKartEveryStop", true),
                "SILVER", Map.of(
                        "mandatoryStops", 16, "maxStintMinutes", 40, "firstStintMaxMinutes", 30,
                        "changeDriverEveryStop", true, "maxConsecutiveStintsPerDriver", 1, "changeKartEveryStop", true)));
        RaceSetup existing = RaceSetup.builder()
                .sessionId("session-1")
                .durationHours(6)
                .blueprintId("keb-2025")
                .categoryOverridesJson(objectMapper.writeValueAsString(oldOverrides))
                .build();
        when(raceBlueprintService.getDocument()).thenReturn(categoryDocument);
        when(raceBlueprintService.getRace(6)).thenReturn(sixHourRace);
        when(raceBlueprintService.getRace(3)).thenReturn(threeHourRace);
        when(raceSetupRepository.findById("session-1")).thenReturn(Optional.of(existing));
        when(raceSetupRepository.save(any(RaceSetup.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));

        RaceSetup updated = raceSetupService.update(
                "session-1", 3, oldOverrides, null, "keb-2025", null);
        JsonNode updatedOverrides = raceSetupService.categoryOverrides(updated);

        assertEquals(99, updatedOverrides.path("PRO").path("mandatoryStops").asInt());
        assertEquals(10, updatedOverrides.path("GOLD").path("mandatoryStops").asInt());
        assertEquals(11, updatedOverrides.path("SILVER").path("mandatoryStops").asInt());
        assertEquals(25, updatedOverrides.path("PRO").path("maxStintMinutes").asInt());
    }
}
