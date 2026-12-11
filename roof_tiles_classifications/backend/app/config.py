from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_DIR.parent.parent
SAMPLE_PHOTOS_DIR = REPO_ROOT / "data" / "images"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    openai_api_key: str = ""
    openai_vision_model: str = "gpt-6-luna"
    openai_text_model: str = "gpt-6-luna"
    openai_base_url: str | None = None
    confidence_threshold: float = 0.70
    max_image_dimension: int = 1600


settings = Settings()
