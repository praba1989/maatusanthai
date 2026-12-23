from django.core.management.base import BaseCommand, CommandError

from billing.ledger_check import mismatches


class Command(BaseCommand):
    help = "Checks that the sum of ledger rows equals the balance for every user. Exits with an error if not."

    def handle(self, *args: object, **options: object) -> None:
        problems = mismatches()
        for user_id, kind, balance, total in problems:
            self.stderr.write(f"user {user_id} {kind}: balance {balance}, ledger {total}")
        if problems:
            raise CommandError(f"{len(problems)} balances do not match the ledger")
        self.stdout.write("Ledger and balances agree.")
