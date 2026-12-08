import hashlib
import hmac
import secrets
from threading import BoundedSemaphore

from cryptography.exceptions import InvalidKey
from cryptography.hazmat.primitives.kdf.argon2 import Argon2id

_hash_slots = BoundedSemaphore(4)


def password_hash(password: str) -> str:
    with _hash_slots:
        return Argon2id(
            salt=secrets.token_bytes(16), length=32, iterations=2, lanes=1, memory_cost=19 * 1024,
        ).derive_phc_encoded(password.encode())


def password_matches(password: str, digest: str) -> bool:
    with _hash_slots:
        try:
            Argon2id.verify_phc_encoded(password.encode(), digest)
        except InvalidKey:
            return False
    return True


def legacy_hash(password: str, salt: bytes) -> str:
    with _hash_slots:
        digest = hashlib.scrypt(password.encode(), salt=salt, n=2**16, r=8, p=2, maxmem=128 * 1024 * 1024)
    return f"{salt.hex()}:{digest.hex()}"


def operator_password_matches(password: str, digest: str) -> bool:
    if digest.startswith("$argon2id$"):
        return password_matches(password, digest)
    try:
        salt = bytes.fromhex(digest.split(":", 1)[0])
    except ValueError:
        return False
    return hmac.compare_digest(legacy_hash(password, salt), digest)
