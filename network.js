/**
 * Network Logic - Improved PeerJS with retries and TURN servers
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
    }

    // Use free TURN servers for better NAT traversal
    getPeerConfig() {
        return {
            debug: 0,
            config: {
                iceServers: [
                    { urls: 'stun:stun.l.google.com:19302' },
                    { urls: 'stun:stun1.l.google.com:19302' },
                    { urls: 'stun:stun2.l.google.com:19302' },
                    { urls: 'stun:stun3.l.google.com:19302' },
                    { urls: 'stun:stun4.l.google.com:19302' },
                    { urls: 'stun:global.stun.twilio.com:3478' },
                    // Free TURN servers (OpenRelay)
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

    initHost() {
        this.isHost = true;
        this.retryCount = 0;
        this.createHostPeer();
    }

    createHostPeer() {
        const rawId = Math.random().toString(36).substring(2, 8).toUpperCase();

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
            console.log('Host ready:', id);
            if (this.callbacks.onReady) this.callbacks.onReady(id);
        });

        this.peer.on('connection', (conn) => {
            this.handleIncomingConnection(conn);
        });

        this.peer.on('error', (err) => {
            clearTimeout(timeout);
            console.error('Host error:', err.type, err);

            if (err.type === 'unavailable-id') {
                // ID taken, try another
                this.createHostPeer();
            } else if (err.type === 'network' || err.type === 'server-error') {
                this.retryHost();
            } else if (this.callbacks.onError) {
                this.callbacks.onError(err);
            }
        });

        this.peer.on('disconnected', () => {
            console.log('Host disconnected, reconnecting...');
            if (this.peer && !this.peer.destroyed) {
                this.peer.reconnect();
            }
        });
    }

    retryHost() {
        this.retryCount++;
        if (this.retryCount <= this.maxRetries) {
            console.log(`Retrying host creation (${this.retryCount}/${this.maxRetries})...`);
            setTimeout(() => this.createHostPeer(), 1000 * this.retryCount);
        } else if (this.callbacks.onError) {
            this.callbacks.onError({ type: 'max-retries', message: 'Could not create game after multiple attempts' });
        }
    }

    initClient(hostId) {
        this.isHost = false;
        this.retryCount = 0;
        this.targetHostId = hostId;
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
                this.retryClient();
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
                // Host doesn't exist
                if (this.callbacks.onError) {
                    this.callbacks.onError({ type: 'peer-unavailable', message: 'Game not found. Check the ID.' });
                }
            } else if (err.type === 'network' || err.type === 'server-error') {
                this.retryClient();
            } else if (this.callbacks.onError) {
                this.callbacks.onError(err);
            }
        });

        this.peer.on('disconnected', () => {
            console.log('Client disconnected, reconnecting...');
            if (this.peer && !this.peer.destroyed) {
                this.peer.reconnect();
            }
        });
    }

    retryClient() {
        this.retryCount++;
        if (this.retryCount <= this.maxRetries) {
            console.log(`Retrying connection (${this.retryCount}/${this.maxRetries})...`);
            setTimeout(() => this.createClientPeer(this.targetHostId), 1000 * this.retryCount);
        } else if (this.callbacks.onError) {
            this.callbacks.onError({ type: 'max-retries', message: 'Could not connect after multiple attempts' });
        }
    }

    handleIncomingConnection(conn) {
        console.log('Incoming connection from:', conn.peer);
        this.connections.push(conn);

        conn.on('open', () => {
            console.log('Connection open with:', conn.peer);
            if (this.callbacks.onPeerConnect) this.callbacks.onPeerConnect(conn.peer);
        });

        conn.on('data', (data) => {
            if (this.callbacks.onData) this.callbacks.onData(data, conn.peer);
        });

        conn.on('close', () => {
            console.log('Connection closed:', conn.peer);
            this.connections = this.connections.filter(c => c !== conn);
            if (this.callbacks.onPeerDisconnect) this.callbacks.onPeerDisconnect(conn.peer);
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
            clearTimeout(timeout);
            this.retryCount = 0;
            console.log('Connected to host!');
            if (this.callbacks.onConnect) this.callbacks.onConnect();
        });

        this.hostConn.on('data', (data) => {
            if (this.callbacks.onData) this.callbacks.onData(data, 'HOST');
        });

        this.hostConn.on('close', () => {
            console.log('Host connection closed');
        });

        this.hostConn.on('error', (err) => {
            clearTimeout(timeout);
            console.error('Host connection error:', err);
        });
    }

    sendToHost(type, payload) {
        if (this.hostConn && this.hostConn.open) {
            try { this.hostConn.send({ type, payload }); } catch (e) { console.error('SendToHost error:', e); }
        }
    }

    destroy() {
        if (this.peer) {
            this.peer.destroy();
            this.peer = null;
        }
    }
}
