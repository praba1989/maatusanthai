"""Creates the first super admin. The password is typed at the prompt, never passed on the command line."""

import getpass

from django.contrib.auth.hashers import make_password
from django.core.management.base import BaseCommand, CommandError, CommandParser

from accounts.models import Staff, StaffRole
from core import audit


class Command(BaseCommand):
    help = "Create a super admin account for the admin panel."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("email")
        parser.add_argument("name")

    def handle(self, *args: object, **options: object) -> None:
        email = str(options["email"]).strip().lower()
        if Staff.objects.filter(email=email).exists():
            raise CommandError("A staff account with this email exists.")
        password = getpass.getpass("Password (12 characters or more): ")
        if len(password) < 12 or password != getpass.getpass("Password again: "):
            raise CommandError("Passwords must match and have 12 characters or more.")
        staff = Staff.objects.create(
            email=email,
            name=str(options["name"]),
            role=StaffRole.SUPER_ADMIN,
            password_hash=make_password(password),
        )
        audit.record(None, "staff.create_super_admin", target_type="staff", target_id=staff.pk)
        self.stdout.write(self.style.SUCCESS(f"Super admin {email} created."))
