from django.urls import path

from trips.api import views

urlpatterns = [
    path("health/", views.HealthView.as_view(), name="health"),
    path("trips/plan/", views.TripPlanView.as_view(), name="trip-plan"),
    path("geocode/", views.GeocodeView.as_view(), name="geocode"),
]
