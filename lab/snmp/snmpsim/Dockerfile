# Emulador de agente SNMP (snmpsim, mantido pela LeXtudio) para o laboratório.
FROM python:3.12-slim
RUN pip install --no-cache-dir snmpsim cryptography \
 && useradd --system --no-create-home snmpsim \
 && mkdir -p /data /cache && chown snmpsim /cache
COPY gen_snmprec.py /usr/local/bin/gen_snmprec.py
EXPOSE 161/udp
# Escuta na 161/udp como root e já baixa os privilégios para o usuário snmpsim.
ENTRYPOINT ["snmpsim-command-responder", "--data-dir=/data", "--cache-dir=/cache", \
            "--agent-udpv4-endpoint=0.0.0.0:161", "--process-user=snmpsim", "--process-group=nogroup"]
