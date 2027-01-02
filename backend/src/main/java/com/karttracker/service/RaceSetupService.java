package com.karttracker.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.karttracker.model.RaceSetup;
import com.karttracker.repository.RaceSetupRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Map;
import java.time.Instant;
import java.net.URI;
import java.util.List;
import java.util.Objects;

@Service
@RequiredArgsConstructor
public class RaceSetupService {

    private final RaceSetupRepository raceSetupRepository;
    private final RaceBlueprintService raceBlueprintService;
    private final ObjectMapper objectMapper;

    @Transactional
    public RaceSetup initialize(String sessionId, int durationHours) {
        return initialize(sessionId, durationHours, null);
    }

    @Transactional
    public RaceSetup initialize(String sessionId, int durationHours, String timingUrl) {
        RaceSetup existing = raceSetupRepository.findById(sessionId).orElse(null);
        if (existing != null) return existing;
        boolean kebRace = isKebTimingUrl(timingUrl);
        JsonNode race;
        if (kebRace) {
            race = raceBlueprintService.getRace(durationHours);
        } else if (durationHours < 1 || durationHours > 48) {
            throw new IllegalArgumentException("Manual race duration must be between 1 and 48 hours");
        } else {
            race = null;
        }
        RaceSetup setup = RaceSetup.builder()
                .sessionId(sessionId)
                .durationHours(durationHours)
                .blueprintId(kebRace ? "keb-2025" : "manual")
                .categoryOverridesJson(serialize(kebRace ? categoryDefaults(race) : manualDefaults(durationHours)))
                .build();
        return raceSetupRepository.save(setup);
    }

    @Transactional
    public RaceSetup getOrInitialize(String sessionId) {
        return raceSetupRepository.findById(sessionId)
                .orElseGet(() -> initialize(sessionId, 6, null));
    }

    @Transactional
    public RaceSetup getOrInitialize(String sessionId, String timingUrl) {
        return raceSetupRepository.findById(sessionId)
                .orElseGet(() -> initialize(sessionId, 6, timingUrl));
    }

    @Transactional
    public RaceSetup update(String sessionId, Integer durationHours,
                            JsonNode categoryOverrides, String trackId,
                            String blueprintId, Instant raceStartAt) {
        if (durationHours == null) {
            throw new IllegalArgumentException("Race duration is required");
        }
        RaceSetup setup = getOrInitialize(sessionId);
        String resolvedBlueprintId = blueprintId == null || blueprintId.isBlank()
                ? setup.getBlueprintId()
                : blueprintId;
        if (!"keb-2025".equals(resolvedBlueprintId) && !"manual".equals(resolvedBlueprintId)) {
            throw new IllegalArgumentException("Unsupported race setup blueprint");
        }
        JsonNode race = null;
        if ("keb-2025".equals(resolvedBlueprintId)) {
            race = raceBlueprintService.getRace(durationHours);
        } else if (durationHours < 1 || durationHours > 48) {
            throw new IllegalArgumentException("Manual race duration must be between 1 and 48 hours");
        }
        int previousDurationHours = setup.getDurationHours();
        setup.setDurationHours(durationHours);
        setup.setBlueprintId(resolvedBlueprintId);
        setup.setTrackId(trackId);
        setup.setRaceStartAt(raceStartAt);
        if (categoryOverrides != null) {
            JsonNode overridesToSave = categoryOverrides;
            if ("keb-2025".equals(resolvedBlueprintId)
                    && previousDurationHours != durationHours) {
                JsonNode previousDefaults = categoryDefaults(
                        raceBlueprintService.getRace(previousDurationHours));
                JsonNode nextDefaults = categoryDefaults(race);
                overridesToSave = rebaseKebCategoryOverrides(
                        categoryOverrides, categoryOverrides(setup), previousDefaults, nextDefaults);
            }
            setup.setCategoryOverridesJson(serialize(overridesToSave));
        } else if ("keb-2025".equals(resolvedBlueprintId)) {
            setup.setCategoryOverridesJson(serialize(categoryDefaults(race)));
        } else if (setup.getCategoryOverridesJson() == null) {
            setup.setCategoryOverridesJson(serialize(objectMapper.createObjectNode()));
        }
        return raceSetupRepository.save(setup);
    }

    public JsonNode categoryOverrides(RaceSetup setup) {
        try {
            return objectMapper.readTree(setup.getCategoryOverridesJson());
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Invalid stored category overrides", e);
        }
    }

    private JsonNode categoryDefaults(JsonNode race) {
        JsonNode mandatory = race.path("mandatoryPitStops");
        JsonNode stint = race.path("stintMinutes");
        JsonNode categoryRules = raceBlueprintService.getDocument().path("categories");
        return objectMapper.valueToTree(Map.of(
                    "categories", List.of("PRO", "GOLD", "SILVER"),
                    "PRO", Map.of(
                            "mandatoryStops", mandatory.path("PRO").asInt(),
                            "maxStintMinutes", stint.path("max").asInt(),
                            "firstStintMaxMinutes", stint.path("firstStintMax").path("PRO").isMissingNode()
                                    ? stint.path("max").asInt()
                                    : stint.path("firstStintMax").path("PRO").asInt(),
                            "changeDriverEveryStop", categoryRules.path("PRO").path("changeDriverEveryStop").asBoolean(false),
                            "maxConsecutiveStintsPerDriver", categoryRules.path("PRO").path("maxConsecutiveStintsPerDriver").asInt(2),
                            "changeKartEveryStop", categoryRules.path("PRO").path("changeKartEveryStop").asBoolean(true)),
                    "GOLD", Map.of(
                            "mandatoryStops", mandatory.path("GOLD").asInt(),
                            "maxStintMinutes", stint.path("max").asInt(),
                            "firstStintMaxMinutes", stint.path("firstStintMax").path("GOLD").isMissingNode()
                                    ? stint.path("max").asInt()
                                    : stint.path("firstStintMax").path("GOLD").asInt(),
                            "changeDriverEveryStop", categoryRules.path("GOLD").path("changeDriverEveryStop").asBoolean(false),
                            "maxConsecutiveStintsPerDriver", categoryRules.path("GOLD").path("maxConsecutiveStintsPerDriver").asInt(2),
                            "changeKartEveryStop", categoryRules.path("GOLD").path("changeKartEveryStop").asBoolean(true)),
                    "SILVER", Map.of(
                            "mandatoryStops", mandatory.path("SILVER").asInt(),
                            "maxStintMinutes", stint.path("max").asInt(),
                            "firstStintMaxMinutes", stint.path("firstStintMax").path("SILVER").isMissingNode()
                                    ? stint.path("max").asInt()
                                    : stint.path("firstStintMax").path("SILVER").asInt(),
                            "changeDriverEveryStop", categoryRules.path("SILVER").path("changeDriverEveryStop").asBoolean(false),
                            "maxConsecutiveStintsPerDriver", categoryRules.path("SILVER").path("maxConsecutiveStintsPerDriver").asInt(2),
                            "changeKartEveryStop", categoryRules.path("SILVER").path("changeKartEveryStop").asBoolean(true))
            ));
    }

    private JsonNode manualDefaults(int durationHours) {
        int durationMinutes = durationHours * 60;
        return objectMapper.valueToTree(Map.of(
                "categories", List.of("Category"),
                "Category", Map.of(
                        "mandatoryStops", 0,
                        "maxStintMinutes", durationMinutes,
                        "firstStintMaxMinutes", durationMinutes,
                        "changeDriverEveryStop", false,
                        "maxConsecutiveStintsPerDriver", 2,
                        "changeKartEveryStop", true)));
    }

    private JsonNode rebaseKebCategoryOverrides(
            JsonNode submitted,
            JsonNode previous,
            JsonNode previousDefaults,
            JsonNode nextDefaults
    ) {
        ObjectNode rebased = ((ObjectNode) nextDefaults).deepCopy();
        if (submitted.path("rules").isObject()) {
            rebased.set("rules", submitted.path("rules").deepCopy());
        }
        for (String category : List.of("PRO", "GOLD", "SILVER")) {
            ObjectNode rebasedCategory = (ObjectNode) rebased.path(category);
            JsonNode previousCategory = previous.path(category);
            JsonNode previousDefaultCategory = previousDefaults.path(category);
            JsonNode submittedCategory = submitted.path(category);
            for (String field : List.of(
                    "mandatoryStops",
                    "maxStintMinutes",
                    "firstStintMaxMinutes",
                    "changeDriverEveryStop",
                    "maxConsecutiveStintsPerDriver",
                    "changeKartEveryStop")) {
                JsonNode previousValue = previousCategory.get(field);
                JsonNode previousDefault = previousDefaultCategory.get(field);
                JsonNode submittedValue = submittedCategory.get(field);
                boolean editedNow = submittedValue != null
                        && !Objects.equals(submittedValue, previousValue);
                boolean customPreviously = previousValue != null
                        && previousDefault != null
                        && !previousValue.equals(previousDefault);
                if (editedNow) {
                    rebasedCategory.set(field, submittedValue.deepCopy());
                } else if (customPreviously) {
                    rebasedCategory.set(field, previousValue.deepCopy());
                }
            }
        }
        return rebased;
    }

    private boolean isKebTimingUrl(String timingUrl) {
        if (timingUrl == null || timingUrl.isBlank()) return false;
        try {
            URI uri = URI.create(timingUrl.trim());
            String path = uri.getPath() == null ? "" : uri.getPath().replaceAll("/+$", "");
            return "www.apex-timing.com".equalsIgnoreCase(uri.getHost())
                    && "/live-timing/karting-events-bulgaria".equalsIgnoreCase(path);
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    private String serialize(JsonNode value) {
        try {
            return objectMapper.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            throw new IllegalArgumentException("Category overrides must be valid JSON", e);
        }
    }
}
