# Raspberry Pi Monitoring Stack

Kubernetes monitoring and logging infrastructure for Raspberry Pi using Grafana, Prometheus, Loki, and Node Exporter with GitOps deployment via Flux.

## Features

- Full Hardware Monitoring (CPU, Memory, Disk, Network, Temperature)
- Kubernetes Cluster Monitoring (Pods, Deployments, Services, Nodes)
- Complete Log Aggregation (All pods and system logs via Loki)
- Auto Data Source Provisioning (Grafana ready out-of-the-box)
- GitOps Ready (Infrastructure as Code with Flux)
- Production Grade (RBAC, Persistent Storage, Retention Policies)

## Recommended Dashboards

Import these dashboards in Grafana after deployment:

### Hardware Monitoring
- **Dashboard 1860** - Node Exporter Full (hardware metrics)
- **Dashboard 11074** - [Node Exporter Dashboard EN 20201010-StarsL.cn](https://grafana.com/grafana/dashboards/11074)

### Kubernetes Monitoring
- **Dashboard 7249** - [Kubernetes Cluster](https://grafana.com/grafana/dashboards/7249)
- **Dashboard 15661** - [K8S Dashboard EN](https://grafana.com/grafana/dashboards/15661)

### Logs Monitoring
- **Dashboard 14055** - [Loki Stack Monitoring (Promtail, Loki)](https://grafana.com/grafana/dashboards/14055)

## Quick Deploy

### Option 1: Direct Kubernetes Apply
```bash
kubectl apply -f k8s/
kubectl get pods -n monitoring
```

### Option 2: GitOps with Flux (Recommended)

This repository is reconciled by the `pi-grafana` Flux source declared in [`pi-aws`](https://github.com/ulyssetsd/pi-aws). Create the `monitoring/grafana-admin` Secret with key `admin-password` before applying the stack; the password is not stored in this repository.

## Access

- **Grafana**: https://grafana.ulyssetassidis.fr
- **Login**: Use credentials configured during first setup

## Log Queries Examples

```logql
# All logs from monitoring namespace
{namespace="monitoring"}

# Filter by log level
{namespace="monitoring"} |= "error"

# System logs
{job="systemd-journal"}
```

## Management Commands

```bash
# Deploy/update the stack
kubectl apply -f k8s/

# Check status
kubectl get all -n monitoring

# View logs
kubectl logs -f deployment/grafana -n monitoring
```

## Stack Components

```
k8s/
├── namespace.yaml             # monitoring namespace
├── prometheus-rbac.yaml       # RBAC for cluster-wide metrics
├── prometheus-config.yaml     # scraping configuration  
├── prometheus.yaml            # prometheus deployment
├── grafana-provisioning.yaml  # auto data source config
├── grafana.yaml              # grafana with ingress
├── node-exporter.yaml        # hardware metrics collector
├── kube-state-metrics.yaml   # kubernetes state metrics
├── loki-config.yaml          # log storage configuration
├── loki.yaml                 # loki deployment
├── alloy-config.alloy        # converted log collection rules
├── alloy.yaml                # log collection daemonset
└── kustomization.yaml        # deployment manifest
```

## What's Monitored

**Hardware (Node Exporter):**
CPU usage, memory, disk, network, temperature, uptime

**Kubernetes (kube-state-metrics):**
Pod status, deployments, services, node capacity

**Logs (Grafana Alloy → Loki):**
All pod logs, system logs, JSON parsing, 7-day retention

## Configuration

**Customization:**
- Update ingress hostname in `k8s/grafana.yaml` for your domain
- Grafana reads its admin password from the `monitoring/grafana-admin` Secret (`admin-password` key)

**Storage:**
- Grafana: 5GB persistent volume
- Prometheus: 90 days retention / 10GB limit
- Loki: 10GB storage / 7-day retention

## Vigie

Open [Vigie](https://grafana.ulyssetassidis.fr/vigie/) over LAN or WireGuard with a Grafana server administrator session. Install from the browser menu. Enable notifications in Alertes on each device. Enabling sends a test. To remove an enrolled phone, disable notifications on it before removing the app. A browser subscription remains active after Grafana logout.

The monitoring namespace needs the Secret `vigie-alerts` with key `token` from a dedicated Grafana Viewer service account. Rotate the token in Grafana and the Secret, then restart Vigie. The single replica keeps VAPID keys, browser subscriptions, queued messages and up to 90 days of incident history on `vigie-data`. Protect this volume as sensitive data. Losing the keys requires resetting the site's push permissions and enrolling devices again.

Vigie polls Grafana Alertmanager every 20 seconds and samples both node exporters every 15 seconds. Push delivery needs outbound internet. An outage of the Pi itself can prevent delivery. A newly enrolled device will see ongoing alerts in the app and receive future transitions. The application allows confirmed eviction of selected ReplicaSet pods. RoleBindings grant pod listing, log reads and eviction in media, apartment-watch and sebastien-haikus. The server applies the narrower restart list in `k8s/vigie/server.cjs`.

Run the notification simulation with the deployed Node dependencies and an isolated in-memory database.

```sh
kubectl -n monitoring exec -i deploy/vigie -c vigie -- node - /src/server.cjs < tests/vigie.cjs
```
