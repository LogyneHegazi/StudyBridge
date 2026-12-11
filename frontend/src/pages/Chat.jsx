import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import { TutorAvatar } from '../components/listings/ListingMeta';
import Alert from '../components/ui/Alert';
import Icon from '../components/ui/Icon';
import PageHeader from '../components/ui/PageHeader';
import PageState from '../components/ui/PageState';
import { useActivity } from '../components/activityContext';
import { getSavedUser } from '../services/auth';
import './Chat.css';

const API_URL = 'http://localhost:3000';

function senderId(message) {
    return typeof message.sender === 'object' ? message.sender?._id : message.sender;
}

function ConversationChat({ sessionRequestId, token, currentUser, context }) {
    const [conversation, setConversation] = useState(null);
    const [messages, setMessages] = useState([]);
    const [content, setContent] = useState('');
    const [loading, setLoading] = useState(true);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState('');
    const [historyError, setHistoryError] = useState('');
    const [connection, setConnection] = useState('Connecting');

    const socketRef = useRef(null);
    const pendingSend = useRef(null);
    const chatRef = useRef(null);
    const transcriptRef = useRef(null);
    const followMessages = useRef(true);
    const userId = currentUser?._id ?? currentUser?.id;
    const { refreshActivity } = useActivity();

    useEffect(() => {
        const controller = new AbortController();
        let socket;

        async function loadChat() {
            try {
                const options = { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal };
                const conversationResponse = await fetch(`${API_URL}/api/messages/request/${sessionRequestId}`, options);
                const conversationData = await conversationResponse.json();
                if (!conversationResponse.ok) throw new Error(conversationData.message || 'Could not load conversation.');
                if (controller.signal.aborted) return;

                const current = conversationData.conversation;
                setConversation(current);
                const historyResponse = await fetch(`${API_URL}/api/messages/conversations/${current._id}`, options);
                const history = await historyResponse.json();
                if (!historyResponse.ok) throw new Error(history.message || 'Could not load messages.');
                if (controller.signal.aborted) return;

                setMessages(history.messages || []);
                socket = io(API_URL, { auth: { token } });
                socketRef.current = socket;

                socket.on('connect', () => {
                    setConnection('Connecting');
                    socket.emit('conversation:join', current._id, result => {
                        if (controller.signal.aborted || !socket.connected) return;
                        if (!result?.success) {
                            setConnection('Disconnected');
                            setError(result?.message || 'Could not join chat.');
                            return;
                        }
                        setConnection('Connected');
                        refreshActivity();
                        setError(previous => previous === 'Could not connect to chat. Please check your login.' ? '' : previous);
                    });
                });

                socket.on('disconnect', () => {
                    if (controller.signal.aborted) return;
                    setConnection('Disconnected');
                    if (pendingSend.current) {
                        pendingSend.current = null;
                        setSending(false);
                        setError('The connection was interrupted before the message was confirmed.');
                    }
                });

                socket.on('connect_error', () => {
                    if (controller.signal.aborted) return;
                    setConnection('Disconnected');
                    setError('Could not connect to chat. Please check your login.');
                });

                socket.on('message:new', newMessage => {
                    if (controller.signal.aborted) return;
                    // The chat is open, so a message from the other person is seen straight away.
                    if (String(senderId(newMessage)) !== String(userId)) {
                        socket.emit('conversation:read', current._id, () => refreshActivity());
                    }
                    setMessages(previous => previous.some(message => message._id === newMessage._id)
                        ? previous : [...previous, newMessage]);
                });
            } catch (error) {
                if (!controller.signal.aborted) setHistoryError(error.message || 'Something went wrong.');
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        }

        loadChat();
        return () => {
            controller.abort();
            pendingSend.current = null;
            socketRef.current = null;
            socket?.disconnect();
        };
    }, [sessionRequestId, token, userId, refreshActivity]);

    useEffect(() => {
        const transcript = transcriptRef.current;
        if (transcript && followMessages.current) transcript.scrollTop = transcript.scrollHeight;
    }, [messages, loading]);

    useEffect(() => {
        const viewport = window.visualViewport;
        const panel = chatRef.current;
        if (!viewport || !panel) return;

        function resizePanel() {
            panel.style.setProperty('--chat-viewport-height', `${viewport.height}px`);
            const transcript = transcriptRef.current;
            if (transcript && followMessages.current) transcript.scrollTop = transcript.scrollHeight;
        }

        resizePanel();
        viewport.addEventListener('resize', resizePanel);
        return () => viewport.removeEventListener('resize', resizePanel);
    }, [loading, historyError]);

    function sendMessage(event) {
        event.preventDefault();
        const message = content.trim();
        const socket = socketRef.current;
        if (!message || !conversation || !socket?.connected || connection !== 'Connected' || pendingSend.current) return;

        const attempt = {};
        pendingSend.current = attempt;
        setSending(true);
        setError('');
        socket.emit('message:send', { conversationId: conversation._id, content: message }, result => {
            if (pendingSend.current !== attempt) return;
            pendingSend.current = null;
            setSending(false);
            if (!result?.success) {
                setError(result?.message || 'Message could not be sent.');
                return;
            }
            setContent('');
        });
    }

    const tutorId = typeof conversation?.tutor === 'object' ? conversation.tutor?._id : conversation?.tutor;
    const fromTutor = context?.from === '/incoming-requests' || (tutorId != null && String(tutorId) === String(userId));
    const fromInbox = context?.from === '/messages';
    const backTo = fromInbox ? '/messages' : fromTutor ? '/incoming-requests' : '/my-sessions';
    const returnLink = <Link className="ui-button ui-button--outline chat-back" to={backTo}>
        <Icon name="arrowLeft" /> {fromInbox ? 'Messages' : fromTutor ? 'Incoming Requests' : 'My Sessions'}
    </Link>;
    const otherName = context?.participantName || messages.find(message =>
        senderId(message) != null && String(senderId(message)) !== String(userId) && message.sender?.name)?.sender.name;

    if (loading || historyError) {
        return (
            <div className="chat-page">
                <PageHeader title="Messages" actions={returnLink} />
                {historyError
                    ? <PageState kind="error" title="Conversation unavailable" description={historyError} />
                    : <PageState kind="loading" title="Loading conversation…" />}
            </div>
        );
    }

    return (
        <div className="chat-page">
            <section className="ui-card chat-container" aria-labelledby="chat-heading" ref={chatRef}>
                <header className="chat-header">
                    <div className="chat-identity">
                        <TutorAvatar name={otherName} />
                        <div>
                            <h1 id="chat-heading">{otherName || 'Session messages'}</h1>
                            {context?.listingTitle && <p>{context.listingTitle}</p>}
                        </div>
                    </div>
                    <div className="chat-header-actions">
                        <span className={`chat-status chat-status--${connection.toLowerCase()}`} role="status">{connection}</span>
                        {returnLink}
                    </div>
                </header>

                <div className="chat-messages" ref={transcriptRef} role="log" aria-label="Messages" tabIndex={0}
                    onScroll={event => {
                        const transcript = event.currentTarget;
                        followMessages.current = transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 40;
                    }}>
                    {messages.length === 0 ? (
                        <PageState title="No messages yet" description="Send a message to start the conversation." />
                    ) : messages.map(message => {
                        const sender = senderId(message);
                        const isMine = sender != null && String(sender) === String(userId);
                        const date = new Date(message.createdAt);

                        return (
                            <article className={`chat-message ${isMine ? 'my-message' : 'other-message'}`} key={message._id}>
                                <span className="message-sender">{isMine ? 'You' : message.sender?.name || otherName || 'Other participant'}</span>
                                <p>{message.content}</p>
                                {Number.isFinite(date.getTime()) && (
                                    <time dateTime={date.toISOString()} title={date.toLocaleString()}>
                                        {date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                    </time>
                                )}
                            </article>
                        );
                    })}
                </div>

                <div className="chat-composer">
                    {error && <Alert tone="error">{error}</Alert>}
                    <form className="chat-input-area" onSubmit={sendMessage}>
                        <div className="ui-field">
                            <label htmlFor="chat-message">Message</label>
                            <input id="chat-message" type="text" value={content} onChange={event => setContent(event.target.value)}
                                placeholder="Write your message…" maxLength={2000} disabled={sending} />
                        </div>
                        <button className="ui-button" type="submit" disabled={!content.trim() || sending || connection !== 'Connected'}>
                            <Icon name="send" />{sending ? 'Sending…' : 'Send'}
                        </button>
                    </form>
                </div>
            </section>
        </div>
    );
}

export default function Chat() {
    const { sessionRequestId } = useParams();
    const { state } = useLocation();
    const token = localStorage.getItem('token');
    const currentUser = getSavedUser();

    if (!token || !sessionRequestId) {
        return <PageState kind="error" title="Conversation unavailable" description="Please log in to access this conversation." />;
    }
    return <ConversationChat key={sessionRequestId} sessionRequestId={sessionRequestId}
        token={token} currentUser={currentUser} context={state} />;
}
