/**
 * Network Logic - PeerJS connections with improved reliability
 */

class NetworkManager {
    constructor(callbacks) {
        this.callbacks = callbacks;
        this.peer = null;
        this.connections = [];
        this.hostConn = null;
        this.myId = null;
        this.isHost = false;
    }

    initHost() {
        this.isHost = true;
        const rawId = Math.random().toString(36).substring(2, 8).toUpperCase();

        // Use reliable PeerJS config
        this.peer = new Peer(rawId, {
            debug: 0,
            config: {
                iceServers: [
                    { urls: 'stun:stun.l.google.com:19302' },
                    { urls: 'stun:stun1.l.google.com:19302' },
                    { urls: 'stun:stun2.l.google.com:19302' }
                ]
            }
        });

        this.peer.on('open', (id) => {
            this.myId = id;
            if (this.callbacks.onReady) this.callbacks.onReady(id);
        });

        this.peer.on('connection', (conn) => {
            this.handleIncomingConnection(conn);
        });

        this.peer.on('error', (err) => {
            console.error('Host error:', err);
            if (this.callbacks.onError) this.callbacks.onError(err);
        });

        this.peer.on('disconnected', () => {
            console.log('Reconnecting...');
            this.peer.reconnect();
        });
    }

    initClient(hostId) {
        this.isHost = false;

        this.peer = new Peer(null, {
            debug: 0,
            config: {
                iceServers: [
                    { urls: 'stun:stun.l.google.com:19302' },
                    { urls: 'stun:stun1.l.google.com:19302' },
                    { urls: 'stun:stun2.l.google.com:19302' }
                ]
            }
        });

        // Set a connection timeout
        const timeout = setTimeout(() => {
            if (!this.hostConn || !this.hostConn.open) {
                console.error('Connection timeout');
                if (this.callbacks.onError) this.callbacks.onError('Connection timeout');
            }
        }, 15000);

        this.peer.on('open', (id) => {
            this.myId = id;
            this.connectToHost(hostId, timeout);
        });

        this.peer.on('error', (err) => {
            clearTimeout(timeout);
            console.error('Client error:', err);
            if (this.callbacks.onError) this.callbacks.onError(err);
        });

        this.peer.on('disconnected', () => {
            console.log('Client reconnecting...');
            this.peer.reconnect();
        });
    }

    handleIncomingConnection(conn) {
        this.connections.push(conn);

        conn.on('open', () => {
            if (this.callbacks.onPeerConnect) this.callbacks.onPeerConnect(conn.peer);
        });

        conn.on('data', (data) => {
            if (this.callbacks.onData) this.callbacks.onData(data, conn.peer);
        });

        conn.on('close', () => {
            this.connections = this.connections.filter(c => c !== conn);
            if (this.callbacks.onPeerDisconnect) this.callbacks.onPeerDisconnect(conn.peer);
        });

        conn.on('error', (err) => {
            console.error('Connection error:', err);
        });
    }

    broadcast(type, payload) {
        if (!this.isHost) return;
        const msg = { type, payload };
        this.connections.forEach(conn => {
            if (conn.open) conn.send(msg);
        });
    }

    sendTo(peerId, type, payload) {
        if (!this.isHost) return;
        const conn = this.connections.find(c => c.peer === peerId);
        if (conn && conn.open) conn.send({ type, payload });
    }

    connectToHost(hostId, timeout) {
        this.hostConn = this.peer.connect(hostId, { reliable: true });

        this.hostConn.on('open', () => {
            clearTimeout(timeout);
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
            if (this.callbacks.onError) this.callbacks.onError(err);
        });
    }

    sendToHost(type, payload) {
        if (this.hostConn && this.hostConn.open) {
            this.hostConn.send({ type, payload });
        }
    }
}
