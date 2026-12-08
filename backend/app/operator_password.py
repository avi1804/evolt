from getpass import getpass
from .auth.passwords import password_hash


def main():
    password = getpass("Local operator password (minimum 12 characters): ")
    if not 12 <= len(password) <= 128:
        raise SystemExit("Use 12 to 128 characters.")
    print(password_hash(password))


if __name__ == "__main__":
    main()
