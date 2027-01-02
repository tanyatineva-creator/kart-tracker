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
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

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
}
