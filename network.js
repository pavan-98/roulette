/**
 * Network Logic - PeerJS with session persistence and reconnection
 */

class NetworkManager {
    constructor(callbacks) {
        this.callbacks = callbacks;
        this.peer = null;
        this.connections = [];
        this.hostConn = null;
        this.myId = null;
        this.isHost = false;
        this.retryCount = 0;
        this.maxRetries = 3;
        this.keepAliveInterval = null;
    }

    getPeerConfig() {
        return {
            debug: 0,
            config: {
                iceServers: [
                    { urls: 'stun:stun.l.google.com:19302' },
                    { urls: 'stun:stun1.l.google.com:19302' },
                    { urls: 'stun:stun2.l.google.com:19302' },
                    { urls: 'stun:stun3.l.google.com:19302' },
                    { urls: 'stun:global.stun.twilio.com:3478' },
                    {
                        urls: 'turn:openrelay.metered.ca:80',
                        username: 'openrelayproject',
                        credential: 'openrelayproject'
                    },
                    {
                        urls: 'turn:openrelay.metered.ca:443',
                        username: 'openrelayproject',
                        credential: 'openrelayproject'
                    }
                ],
                iceCandidatePoolSize: 10
            }
        };
    }

    // Keep connection alive with periodic pings
    startKeepAlive() {
        this.stopKeepAlive();
        this.keepAliveInterval = setInterval(() => {
            if (this.isHost) {
                this.broadcast('PING', { time: Date.now() });
            } else if (this.hostConn && this.hostConn.open) {
                this.sendToHost('PONG', { time: Date.now() });
            }
        }, 25000); // Every 25 seconds
    }

    stopKeepAlive() {
        if (this.keepAliveInterval) {
            clearInterval(this.keepAliveInterval);
            this.keepAliveInterval = null;
        }
    }

    initHost() {
        this.isHost = true;
        this.retryCount = 0;

        // Check for existing session
        const savedSession = sessionStorage.getItem('taraRouletteHost');
        if (savedSession) {
            const session = JSON.parse(savedSession);
            this.createHostPeer(session.id);
        } else {
            this.createHostPeer();
        }
    }

    createHostPeer(existingId = null) {
        const rawId = existingId || Math.random().toString(36).substring(2, 8).toUpperCase();

        if (this.peer) {
            this.peer.destroy();
        }

        this.peer = new Peer(rawId, this.getPeerConfig());

        const timeout = setTimeout(() => {
            if (!this.myId) {
                console.log('Host creation timeout, retrying...');
                this.retryHost();
            }
        }, 10000);

        this.peer.on('open', (id) => {
            clearTimeout(timeout);
            this.myId = id;
            this.retryCount = 0;

            // Save session
            sessionStorage.setItem('taraRouletteHost', JSON.stringify({ id }));

            console.log('Host ready:', id);
            this.startKeepAlive();
            if (this.callbacks.onReady) this.callbacks.onReady(id);
        });

        this.peer.on('connection', (conn) => {
            this.handleIncomingConnection(conn);
        });

        this.peer.on('error', (err) => {
            clearTimeout(timeout);
            console.error('Host error:', err.type, err);

            if (err.type === 'unavailable-id' && existingId) {
                // Our saved ID is taken, generate new one
                sessionStorage.removeItem('taraRouletteHost');
                this.createHostPeer();
            } else if (err.type === 'unavailable-id') {
                this.createHostPeer();
            } else if (err.type === 'network' || err.type === 'server-error') {
                this.retryHost();
            } else if (this.callbacks.onError) {
                this.callbacks.onError(err);
            }
        });

        this.peer.on('disconnected', () => {
            console.log('Host disconnected, reconnecting...');
            if (this.callbacks.onDisconnect) this.callbacks.onDisconnect();
            if (this.peer && !this.peer.destroyed) {
                setTimeout(() => this.peer.reconnect(), 1000);
            }
        });
    }

    retryHost() {
        this.retryCount++;
        if (this.retryCount <= this.maxRetries) {
            console.log(`Retrying host creation (${this.retryCount}/${this.maxRetries})...`);
            setTimeout(() => this.createHostPeer(), 1000 * this.retryCount);
        } else if (this.callbacks.onError) {
            this.callbacks.onError({ type: 'max-retries', message: 'Could not create game. Check your connection.' });
        }
    }

    initClient(hostId) {
        this.isHost = false;
        this.retryCount = 0;
        this.targetHostId = hostId;

        // Save session for reconnect
        sessionStorage.setItem('taraRouletteClient', JSON.stringify({ hostId }));

        this.createClientPeer(hostId);
    }

    createClientPeer(hostId) {
        if (this.peer) {
            this.peer.destroy();
        }

        this.peer = new Peer(null, this.getPeerConfig());

        const timeout = setTimeout(() => {
            if (!this.hostConn || !this.hostConn.open) {
                console.log('Connection timeout');
                if (this.callbacks.onTimeout) {
                    this.callbacks.onTimeout();
                } else {
                    this.retryClient();
                }
            }
        }, 12000);

        this.peer.on('open', (id) => {
            this.myId = id;
            console.log('Client peer ready:', id);
            this.connectToHost(hostId, timeout);
        });

        this.peer.on('error', (err) => {
            clearTimeout(timeout);
            console.error('Client peer error:', err.type, err);

            if (err.type === 'peer-unavailable') {
                if (this.callbacks.onError) {
                    this.callbacks.onError({ type: 'peer-unavailable', message: 'Game not found. It may have ended.' });
                }
            } else if (err.type === 'network' || err.type === 'server-error') {
                this.retryClient();
            } else if (this.callbacks.onError) {
                this.callbacks.onError(err);
            }
        });

        this.peer.on('disconnected', () => {
            console.log('Client disconnected, attempting reconnect...');
            if (this.callbacks.onDisconnect) this.callbacks.onDisconnect();
            if (this.peer && !this.peer.destroyed) {
                setTimeout(() => {
                    this.peer.reconnect();
                    // Try to reconnect to host after peer reconnects
                    setTimeout(() => {
                        if (this.peer.open && (!this.hostConn || !this.hostConn.open)) {
                            this.connectToHost(this.targetHostId);
                        }
                    }, 2000);
                }, 1000);
            }
        });
    }

    retryClient() {
        this.retryCount++;
        if (this.retryCount <= this.maxRetries) {
            console.log(`Retrying connection (${this.retryCount}/${this.maxRetries})...`);
            if (this.callbacks.onRetry) this.callbacks.onRetry(this.retryCount, this.maxRetries);
            setTimeout(() => this.createClientPeer(this.targetHostId), 1500 * this.retryCount);
        } else if (this.callbacks.onError) {
            this.callbacks.onError({ type: 'max-retries', message: 'Could not connect. Check your connection.' });
        }
    }

    handleIncomingConnection(conn) {
        console.log('Incoming connection from:', conn.peer);

        // Check if this peer already has a connection (reconnecting)
        const existing = this.connections.find(c => c.peer === conn.peer);
        if (existing) {
            this.connections = this.connections.filter(c => c !== existing);
        }

        this.connections.push(conn);

        conn.on('open', () => {
            console.log('Connection open with:', conn.peer);
            if (this.callbacks.onPeerConnect) this.callbacks.onPeerConnect(conn.peer, existing ? true : false);
        });

        conn.on('data', (data) => {
            if (data.type === 'PONG') return; // Ignore keep-alive pongs
            if (this.callbacks.onData) this.callbacks.onData(data, conn.peer);
        });

        conn.on('close', () => {
            console.log('Connection closed:', conn.peer);
            this.connections = this.connections.filter(c => c !== conn);
            // Don't immediately call disconnect - they might reconnect
            setTimeout(() => {
                const stillConnected = this.connections.find(c => c.peer === conn.peer);
                if (!stillConnected && this.callbacks.onPeerDisconnect) {
                    this.callbacks.onPeerDisconnect(conn.peer);
                }
            }, 5000); // 5 second grace period for reconnection
        });

        conn.on('error', (err) => {
            console.error('Connection error with peer:', conn.peer, err);
        });
    }

    broadcast(type, payload) {
        if (!this.isHost) return;
        const msg = { type, payload };
        this.connections.forEach(conn => {
            if (conn && conn.open) {
                try { conn.send(msg); } catch (e) { console.error('Send error:', e); }
            }
        });
    }

    sendTo(peerId, type, payload) {
        if (!this.isHost) return;
        const conn = this.connections.find(c => c.peer === peerId);
        if (conn && conn.open) {
            try { conn.send({ type, payload }); } catch (e) { console.error('SendTo error:', e); }
        }
    }

    connectToHost(hostId, timeout) {
        console.log('Connecting to host:', hostId);
        this.hostConn = this.peer.connect(hostId, {
            reliable: true,
            serialization: 'json'
        });

        this.hostConn.on('open', () => {
            if (timeout) clearTimeout(timeout);
            this.retryCount = 0;
            console.log('Connected to host!');
            this.startKeepAlive();
            if (this.callbacks.onConnect) this.callbacks.onConnect();
        });

        this.hostConn.on('data', (data) => {
            if (data.type === 'PING') return; // Ignore keep-alive pings
            if (this.callbacks.onData) this.callbacks.onData(data, 'HOST');
        });

        this.hostConn.on('close', () => {
            console.log('Host connection closed');
            this.stopKeepAlive();
            if (this.callbacks.onHostDisconnect) {
                this.callbacks.onHostDisconnect();
            }
        });

        this.hostConn.on('error', (err) => {
            if (timeout) clearTimeout(timeout);
            console.error('Host connection error:', err);
        });
    }

    sendToHost(type, payload) {
        if (this.hostConn && this.hostConn.open) {
            try { this.hostConn.send({ type, payload }); } catch (e) { console.error('SendToHost error:', e); }
        }
    }

    destroy() {
        this.stopKeepAlive();
        sessionStorage.removeItem('taraRouletteHost');
        sessionStorage.removeItem('taraRouletteClient');
        if (this.peer) {
            this.peer.destroy();
            this.peer = null;
        }
    }
}
