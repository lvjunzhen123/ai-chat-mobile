// ===== AI Chat Mobile App =====
class AIChatApp {
  constructor() {
    // Hardcoded backend configuration
    this.API_BASE = 'http://8.134.32.140:3000';
    this.API_CHAT = '/api/chat';
    this.API_HISTORY = '/api/history';

    // Available models
    this.models = ['deepseek-v4-pro', 'deepseek-v4-flash'];
    this.currentModel = 'deepseek-v4-pro';

    // State
    this.conversations = [];
    this.currentConvId = null;
    this.isGenerating = false;
    this.abortController = null;

    this.init();
  }

  init() {
    this.loadData();
    this.bindEvents();
    this.bindModelToggle();
    this.renderConversationList();

    if (this.conversations.length > 0) {
      this.switchConversation(this.conversations[0].id);
    } else {
      this.showWelcome();
    }
  }

  // ===== Data Management =====
  loadData() {
    try {
      const data = JSON.parse(localStorage.getItem('ai_chat_mobile_data') || '{}');
      this.conversations = data.conversations || [];
      this.currentConvId = data.currentConvId || null;
      this.currentModel = localStorage.getItem('ai_chat_model') || 'deepseek-v4-pro';
    } catch (e) {
      this.conversations = [];
      this.currentConvId = null;
      this.currentModel = 'deepseek-v4-pro';
    }
  }

  saveData() {
    const data = {
      conversations: this.conversations,
      currentConvId: this.currentConvId
    };
    localStorage.setItem('ai_chat_mobile_data', JSON.stringify(data));
    localStorage.setItem('ai_chat_model', this.currentModel);
  }

  getCurrentConv() {
    return this.conversations.find(c => c.id === this.currentConvId) || null;
  }

  // ===== Model Toggle =====
  bindModelToggle() {
    const toggle = document.getElementById('modelToggle');
    // Set initial state
    this.updateModelToggleUI();

    toggle.addEventListener('click', (e) => {
      const option = e.target.closest('.model-option');
      if (!option) return;
      const model = option.dataset.model;
      if (model && this.models.includes(model)) {
        this.currentModel = model;
        this.saveData();
        this.updateModelToggleUI();
      }
    });
  }

  updateModelToggleUI() {
    const options = document.querySelectorAll('.model-option');
    options.forEach(opt => {
      opt.classList.toggle('active', opt.dataset.model === this.currentModel);
    });
  }

  // ===== Event Binding =====
  bindEvents() {
    // Send message
    const sendBtn = document.getElementById('btnSend');
    const msgInput = document.getElementById('messageInput');

    sendBtn.addEventListener('click', () => this.sendMessage());
    msgInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.sendMessage();
      }
    });

    // New conversation
    document.getElementById('btnNewChat').addEventListener('click', () => this.newConversation());

    // Sidebar
    document.getElementById('btnToggleSidebar').addEventListener('click', () => this.toggleSidebar());
    document.getElementById('sidebarOverlay').addEventListener('click', () => this.closeSidebar());

    // Clear all
    document.getElementById('btnClearAll').addEventListener('click', () => this.clearAllConversations());
  }

  // ===== Sidebar =====
  toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebarOverlay');
    sidebar.classList.toggle('open');
    overlay.classList.toggle('visible');
  }

  closeSidebar() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebarOverlay');
    sidebar.classList.remove('open');
    overlay.classList.remove('visible');
  }

  // ===== Conversation Management =====
  newConversation() {
    const conv = {
      id: Date.now().toString(),
      title: '新对话',
      messages: [],
      createdAt: new Date().toISOString()
    };
    this.conversations.unshift(conv);
    this.saveData();
    this.switchConversation(conv.id);
    this.renderConversationList();
    this.closeSidebar();
    document.getElementById('messageInput').focus();
  }

  switchConversation(id) {
    this.currentConvId = id;
    this.saveData();
    this.renderMessages();
    this.renderConversationList();
    document.getElementById('messageInput').focus();
  }

  deleteConversation(id) {
    if (this.conversations.length <= 1) {
      this.showToast('至少保留一个对话', 'error');
      return;
    }
    this.conversations = this.conversations.filter(c => c.id !== id);
    if (this.currentConvId === id) {
      this.currentConvId = this.conversations[0]?.id || null;
    }
    this.saveData();
    this.renderConversationList();
    this.renderMessages();
    if (!this.currentConvId) this.showWelcome();
  }

  clearAllConversations() {
    this.conversations = [];
    this.currentConvId = null;
    this.saveData();
    this.renderConversationList();
    this.showWelcome();
    this.closeSidebar();
    this.showToast('所有对话已清除', 'success');
  }

  // ===== Message Handling =====
  async sendMessage() {
    const input = document.getElementById('messageInput');
    const content = input.value.trim();
    if (!content || this.isGenerating) return;

    // Create conversation if none
    if (!this.getCurrentConv()) {
      this.newConversation();
    }

    const conv = this.getCurrentConv();

    // Update title from first message
    if (conv.messages.length === 0) {
      conv.title = content.substring(0, 30) + (content.length > 30 ? '...' : '');
    }

    // Add user message
    conv.messages.push({ role: 'user', content, timestamp: new Date().toISOString() });
    input.value = '';
    this.saveData();
    this.renderMessages();
    this.renderConversationList();

    // Call backend API
    this.isGenerating = true;
    this.updateSendButton();
    this.showTypingIndicator();
    this.scrollToBottom();

    // Create placeholder for streaming response
    const placeholderIdx = conv.messages.length;
    conv.messages.push({
      role: 'assistant',
      content: '',
      timestamp: new Date().toISOString()
    });

    try {
      let accumulatedContent = '';
      // Only send messages before the placeholder (exclude the empty assistant placeholder)
      const userMessages = conv.messages.slice(0, placeholderIdx).filter(m => m.role === 'user' || m.role === 'assistant');
      await this.callChatAPI(userMessages, (chunk, fullText) => {
        accumulatedContent = fullText;
        conv.messages[placeholderIdx].content = fullText;
        this.renderMessages();
      });
      conv.messages[placeholderIdx].content = accumulatedContent;
      conv.messages[placeholderIdx].timestamp = new Date().toISOString();
      this.saveData();
    } catch (err) {
      const lastMsg = conv.messages[conv.messages.length - 1];
      if (lastMsg && lastMsg.role === 'assistant' && !lastMsg.content) {
        lastMsg.content = '抱歉，发生错误：' + err.message;
        lastMsg.error = true;
      } else {
        conv.messages[placeholderIdx] = {
          role: 'assistant',
          content: '抱歉，发生错误：' + err.message,
          timestamp: new Date().toISOString(),
          error: true
        };
      }
      this.saveData();
    }

    this.hideTypingIndicator();
    this.isGenerating = false;
    this.updateSendButton();
    this.renderMessages();
    this.scrollToBottom();
  }

  async callChatAPI(messages, onChunk) {
    this.abortController = new AbortController();

    // Build messages array for backend: only role + content
    const apiMessages = messages.map(m => ({
      role: m.role,
      content: m.content
    }));

    const response = await fetch(this.API_BASE + this.API_CHAT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        sessionId: this.currentConvId,
        model: this.currentModel,
        messages: apiMessages
      }),
      signal: this.abortController.signal
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error?.message || err.message || `HTTP ${response.status}`);
    }

    // Backend returns plain JSON, not SSE stream
    const data = await response.json();

    // Extract AI reply content (match backend format)
    let aiContent = '';
    if (data.result) {
      aiContent = data.result;
    } else if (data.content) {
      aiContent = data.content;
    } else if (data.message) {
      aiContent = typeof data.message === 'string' ? data.message : (data.message.content || '');
    } else if (data.choices && data.choices[0]) {
      aiContent = data.choices[0].message?.content || data.choices[0].text || '';
    } else if (data.response) {
      aiContent = typeof data.response === 'string' ? data.response : (data.response.text || data.response.content || '');
    } else {
      // Fallback: show raw JSON
      aiContent = JSON.stringify(data);
    }

    if (!aiContent) {
      throw new Error('无响应内容');
    }

    // Simulate typewriter effect client-side
    if (onChunk) {
      let displayed = '';
      // Show in chunks of ~3 chars every 30ms for smooth typing effect
      for (let i = 0; i < aiContent.length; i += 3) {
        if (this.abortController.signal.aborted) return aiContent;
        displayed = aiContent.substring(0, i + 3);
        await new Promise(resolve => setTimeout(resolve, 30));
        onChunk(displayed, displayed);
      }
      // Ensure final full content is rendered
      onChunk(aiContent, aiContent);
    }

    return aiContent;
  }

  stopGeneration() {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.isGenerating = false;
    this.hideTypingIndicator();
    this.updateSendButton();
  }

  // ===== Rendering =====
  renderMessages() {
    const container = document.getElementById('messagesContainer');
    const conv = this.getCurrentConv();

    if (!conv || conv.messages.length === 0) {
      this.showWelcome();
      return;
    }

    container.innerHTML = conv.messages.map(msg => {
      const time = new Date(msg.timestamp).toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit'
      });
      const roleClass = msg.role === 'user' ? 'user' : 'ai';
      const errorClass = msg.error ? ' error' : '';
      const content = this.formatMessage(msg.content);

      return `
        <div class="message-row ${roleClass}">
          <div class="message-bubble${errorClass}">
            ${content}
            <div class="message-time">${time}</div>
          </div>
        </div>
      `;
    }).join('');

    this.scrollToBottom();
  }

  formatMessage(content) {
    let text = content
      .replace(/&/g, '&')
      .replace(/</g, '<')
      .replace(/>/g, '>');

    // Code blocks
    text = text.replace(/```(\w*)\n?([\s\S]*?)```/g, (_, lang, code) => {
      return `<pre><code>${code.trim()}</code></pre>`;
    });

    // Inline code
    text = text.replace(/`([^`]+)`/g, '<code>$1</code>');

    // Bold
    text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

    // Line breaks
    text = text.replace(/\n/g, '<br>');

    return text;
  }

  showWelcome() {
    const container = document.getElementById('messagesContainer');
    container.innerHTML = `
      <div class="welcome-screen">
        <h2>AI Chat</h2>
        <p>开始一段新对话吧</p>
      </div>
    `;
  }

  renderConversationList() {
    const list = document.getElementById('sidebarList');
    if (this.conversations.length === 0) {
      list.innerHTML = '<div class="empty-state">暂无对话记录</div>';
      return;
    }

    list.innerHTML = this.conversations.map(conv => {
      const activeClass = conv.id === this.currentConvId ? ' active' : '';
      const time = new Date(conv.createdAt).toLocaleDateString('zh-CN', {
        month: 'short',
        day: 'numeric'
      });
      return `
        <div class="sidebar-item${activeClass}" data-id="${conv.id}">
          <span class="sidebar-item-title">${this.escapeHtml(conv.title)}</span>
          <span class="sidebar-item-time">${time}</span>
          <button class="sidebar-item-delete" data-delete="${conv.id}" title="删除">×</button>
        </div>
      `;
    }).join('');

    // Bind events
    list.querySelectorAll('.sidebar-item').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.classList.contains('sidebar-item-delete')) return;
        this.switchConversation(item.dataset.id);
        this.closeSidebar();
      });
    });
    list.querySelectorAll('.sidebar-item-delete').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.deleteConversation(btn.dataset.delete);
      });
    });
  }

  updateSendButton() {
    const btn = document.getElementById('btnSend');
    btn.disabled = this.isGenerating;
    btn.textContent = this.isGenerating ? '⏹' : '➤';
    if (this.isGenerating) {
      btn.addEventListener('click', () => this.stopGeneration(), { once: true });
    }
  }

  showTypingIndicator() {
    const container = document.getElementById('messagesContainer');
    const indicator = document.createElement('div');
    indicator.className = 'typing-indicator';
    indicator.id = 'typingIndicator';
    indicator.innerHTML =
      '<div class="typing-dot"></div><div class="typing-dot"></div><div class="typing-dot"></div>';
    container.appendChild(indicator);
    this.scrollToBottom();
  }

  hideTypingIndicator() {
    const indicator = document.getElementById('typingIndicator');
    if (indicator) indicator.remove();
  }

  scrollToBottom() {
    const wrapper = document.getElementById('messagesContainer');
    requestAnimationFrame(() => {
      wrapper.scrollTop = wrapper.scrollHeight;
    });
  }

  // ===== Toast =====
  showToast(message, type = '') {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = 'toast ' + type + ' show';
    clearTimeout(this.toastTimeout);
    this.toastTimeout = setTimeout(() => {
      toast.classList.remove('show');
    }, 2500);
  }

  // ===== Utilities =====
  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
}

// Initialize app
document.addEventListener('DOMContentLoaded', () => {
  window.app = new AIChatApp();
});
