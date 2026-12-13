# Hugging Face Docker Space for the Django API.
#
# The Space repository holds only this file and README.md. The image is built
# from the public GitHub repository, so the deployed code is exactly what is
# on GitHub at REPO_REF (a branch name or a commit SHA).
FROM python:3.12-slim

ARG REPO_REF=main
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# ADD re-downloads the archive on every build, so a rebuild picks up new commits.
ADD https://github.com/Mustehsan-Codes/weather-aware-truck-routing/archive/${REPO_REF}.tar.gz /tmp/source.tar.gz

RUN useradd --create-home --uid 1000 app \
    && mkdir -p /tmp/source /srv/app \
    && tar -xzf /tmp/source.tar.gz -C /tmp/source --strip-components=1 \
    && cp -r /tmp/source/backend/. /srv/app/ \
    && rm -rf /tmp/source /tmp/source.tar.gz \
    && pip install -r /srv/app/requirements.txt

WORKDIR /srv/app
USER app
EXPOSE 7860

# One process with threads: the cache and provider rate limiters live in this
# process and must be shared by every request (see docs/TECHNICAL_DECISIONS.md).
CMD ["gunicorn", "config.wsgi", "--bind", "0.0.0.0:7860", "--workers", "1", "--threads", "4", "--timeout", "120", "--access-logfile", "-"]
