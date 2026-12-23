"""A Django middleware that does nothing.

Django Bolt reads each sync handler's source to guess whether it uses the database. When the
database work is inside a service function, the guess is "no" and the handler runs on the async
event loop, where Django refuses database calls. With any Django middleware on the API, Bolt runs
every sync handler in a worker thread instead, as normal Django does. That is what we want for
every route, so this middleware exists only to turn that on.
"""

from collections.abc import Callable

from django.http import HttpRequest, HttpResponse


class SyncHandlersInThreads:
    def __init__(self, get_response: Callable[[HttpRequest], HttpResponse]) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponse:
        return self.get_response(request)
