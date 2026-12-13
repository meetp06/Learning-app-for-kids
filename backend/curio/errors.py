class CurioError(Exception):
    """Base for all Curio domain errors."""


class RunNotFound(CurioError):
    """No run with this id — in memory or in the store. Maps to a 404."""


class TopicRefused(CurioError):
    """Claude declined the topic. Surface honestly; do not fake a lesson."""

    def __init__(self, topic: str, category: str | None = None):
        self.topic = topic
        self.category = category
        super().__init__(f"Topic refused: {topic!r} (category={category})")


class PlanFailed(CurioError):
    """Planner could not produce a valid LadderSpec. Real failure."""


class MaterializeFailed(CurioError):
    """Materializer could not produce a valid Rung. Skip the tier."""

    def __init__(self, tier_index: int, reason: str):
        self.tier_index = tier_index
        super().__init__(f"Tier {tier_index} failed: {reason}")
