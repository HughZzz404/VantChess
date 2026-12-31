from pathlib import Path

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL

BACKEND_ROOT = Path(__file__).resolve().parents[1]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_ROOT.parent / ".env", extra="ignore")

    postgres_user: str = "vantchess"
    postgres_db: str = "vantchess"
    postgres_password: SecretStr
    postgres_host: str = "127.0.0.1"
    postgres_port: int = 15432
    redis_host: str = "127.0.0.1"
    redis_port: int = 16379
    guest_preview_limit: int = 10

    @property
    def database_url(self) -> URL:
        return URL.create(
            "postgresql+psycopg",
            username=self.postgres_user,
            password=self.postgres_password.get_secret_value(),
            host=self.postgres_host,
            port=self.postgres_port,
            database=self.postgres_db,
        )
