import Sums.Recursive.Recipes
/-! Can a slot pass the translation and still leave a
worker without the evidence it promises? `enough` says no, for every finite
group, at every depth, however the type arguments change. `exact` says that
nothing published is idle: each published requirement is really asked for.
Both are about recipes. An impossible case still counts. -/
namespace Worker
open RecStudy

-- `Slot`, plus the entry point that each call goes to.
mutual
inductive Recipe where
  | constant
  | key (k : Nat)
  | fields (l r : Recipe)
  | call (entry : Nat) (args : Supply)
inductive Supply where
  | nil
  | cons (formal : Nat) (arg : Recipe) (rest : Supply)
end

mutual
def forget : Recipe → Slot
  | .constant => .constant
  | .key k => .residual k
  | .fields l r => .fields (forget l) (forget r)
  | .call _ args => .call (forgets args)
def forgets : Supply → Args
  | .nil => .nil
  | .cons k a rest => .cons k (forget a) (forgets rest)
end

def Has : Supply → Nat → Recipe → Prop
  | .nil, _, _ => False
  | .cons k a rest, j, r => (j = k ∧ r = a) ∨ Has rest j r

-- The evidence in scope: what the caller supplied, or a call's arguments
-- together with the scope in which those arguments are read.
inductive Env where
  | top (supplied : Nat → Prop)
  | frame (args : Supply) (up : Env)

variable (body : Nat → List Recipe) (owns : Nat → Nat → Prop)

-- Running the workers lazily can reach a requirement with no evidence.
inductive Stuck : Env → Recipe → Prop
  | top {S k} : ¬ S k → Stuck (.top S) (.key k)
  | absent {args up k} : (∀ r, ¬ Has args k r) → Stuck (.frame args up) (.key k)
  | look {args up k r} : Has args k r → Stuck up r → Stuck (.frame args up) (.key k)
  | left {env l r} : Stuck env l → Stuck env (.fields l r)
  | right {env l r} : Stuck env r → Stuck env (.fields l r)
  | call {env e args r} : r ∈ body e → Stuck (.frame args env) r → Stuck env (.call e args)

-- Ordinary scoping: use your own parameters, and supply all and only the
-- parameters of the entry you call.
mutual
def within (d : Nat → Prop) : Recipe → Prop
  | .constant => True
  | .key k => d k
  | .fields l r => within d l ∧ within d r
  | .call e args => withins d args ∧ (∀ k, owns e k → ∃ r, Has args k r) ∧
      ∀ k r, Has args k r → owns e k
def withins (d : Nat → Prop) : Supply → Prop
  | .nil => True
  | .cons _ a rest => within d a ∧ withins d rest
end

theorem withinHas {d args k r} (w : withins owns d args) (h : Has args k r) :
    within owns d r := by
  match args with
  | .nil => exact h.elim
  | .cons _ _ _ =>
    rcases h with ⟨rfl,rfl⟩|h
    · exact w.1
    · exact withinHas w.2 h

theorem provideHas {p args k r} (i : instantiate p (forgets args)) (h : Has args k r)
    (pk : p k) : provide p (forget r) := by
  match args with
  | .nil => exact h.elim
  | .cons _ _ _ =>
    rcases h with ⟨rfl,rfl⟩|h
    · exact i.1 pk
    · exact provideHas i.2 h pk

def Fits (p : Nat → Prop) : Env → (Nat → Prop) → Prop
  | .top S, d => ∀ k, d k → p k → S k
  | .frame args up, d => (∀ k, d k → ∃ r, Has args k r) ∧
      ∃ d', Fits p up d' ∧ withins owns d' args ∧ instantiate p (forgets args)

theorem neverStuck {p : Nat → Prop}
    (wf : ∀ e, ∀ r ∈ body e, within owns (owns e) r)
    (met : ∀ e, ∀ r ∈ body e, provide p (forget r))
    {env r} (s : Stuck body env r) :
    ∀ d, Fits owns p env d → within owns d r → provide p (forget r) → False := by
  induction s with
  | top no => intro d f w q; exact no (f _ w q)
  | absent no => intro d f w _; rcases f.1 _ w with ⟨r,h⟩; exact no r h
  | look h _ ih =>
    intro d f _ q
    rcases f with ⟨_,d',f',w',i⟩
    exact ih d' f' (withinHas owns w' h) (provideHas i h q)
  | left _ ih => intro d f w q; exact ih d f w.1 q.1
  | right _ ih => intro d f w q; exact ih d f w.2 q.2
  | @call env e args r m _ ih =>
    intro d f w q
    exact ih (owns e) ⟨w.2.1,d,f,w.1,q⟩ (wf e r m) (met e r m)

-- `all` lists every slot in the group.
def published (all : List Recipe) (k : Nat) := used (system (all.map forget)) k

theorem metBy (all : List Recipe) (listed : ∀ e, ∀ r ∈ body e, r ∈ all) :
    ∀ e, ∀ r ∈ body e, provide (published all) (forget r) := by
  intro e r m
  exact (everyEntry (published all) (all.map forget)).mp
    (sound (system (all.map forget))) _ (List.mem_map_of_mem (listed e r m))

/-- Supply an entry with exactly its published requirements. No slot, at any
depth of recursion, then reaches a requirement without evidence. -/
theorem enough (all : List Recipe) (listed : ∀ e, ∀ r ∈ body e, r ∈ all)
    (wf : ∀ e, ∀ r ∈ body e, within owns (owns e) r)
    (e : Nat) (r : Recipe) (m : r ∈ body e) :
    ¬ Stuck body (.top (published all)) r := fun s =>
  neverStuck body owns wf (metBy body all listed) s (owns e)
    (fun _ _ h => h) (wf e r m) (metBy body all listed e r m)

def plug : Env → Env → Env
  | .top _, new => new
  | .frame args up, new => .frame args (plug up new)
def lacks (j : Nat) : Env → Prop
  | .top S => ∀ k, ¬ S k → k = j
  | .frame _ up => lacks j up

theorem carried {env r j args up s} (h : Stuck body env r) (l : lacks j env)
    (a : Has args j s) (b : Stuck body up s) :
    Stuck body (plug env (.frame args up)) r := by
  induction h with
  | top no => cases l _ no; exact .look a b
  | absent no => exact .absent no
  | look h _ ih => exact .look h (ih l)
  | left _ ih => exact .left (ih l)
  | right _ ih => exact .right (ih l)
  | call m _ ih => exact .call m (ih l)

/-- The worker owning `k` asks for `k` when only `k` is withheld. -/
def Asked (k : Nat) := ∃ e, owns e k ∧ ∃ r ∈ body e, Stuck body (.top (· ≠ k)) r

variable (one : ∀ e e' k, owns e k → owns e' k → e = e')
include one in
theorem reaches {e args k s j} (o : owns e k) (a : Has args k s)
    (q : Asked body owns k) (b : Stuck body (.top (· ≠ j)) s) :
    Stuck body (.top (· ≠ j)) (.call e args) := by
  rcases q with ⟨e',o',r,m,h⟩
  cases one _ _ _ o o'
  exact .call m (carried body (env := .top _) h (fun _ => Classical.not_not.mp) a b)

mutual
theorem askedAll {d : Nat → Prop} (one : ∀ e e' k, owns e k → owns e' k → e = e') :
    ∀ r, within owns d r →
    (∀ j, d j → Stuck body (.top (· ≠ j)) r → Asked body owns j) →
    provide (Asked body owns) (forget r)
  | .constant, _, _ => trivial
  | .key k, w, h => h k w (.top (fun n => n rfl))
  | .fields l r, w, h =>
    ⟨askedAll one l w.1 (fun j dj s => h j dj (.left s)),
     askedAll one r w.2 (fun j dj s => h j dj (.right s))⟩
  | .call _ args, w, h =>
    askedArgs one args w.1 (fun k s a q j dj b =>
      h j dj (reaches body owns one (w.2.2 k s a) a q b))
theorem askedArgs {d : Nat → Prop} (one : ∀ e e' k, owns e k → owns e' k → e = e') :
    ∀ args, withins owns d args →
    (∀ k s, Has args k s → Asked body owns k →
      ∀ j, d j → Stuck body (.top (· ≠ j)) s → Asked body owns j) →
    instantiate (Asked body owns) (forgets args)
  | .nil, _, _ => trivial
  | .cons k a rest, w, h =>
    ⟨fun q => askedAll one a w.1 (h k a (.inl ⟨rfl,rfl⟩) q),
     askedArgs one rest w.2 (fun k' s m => h k' s (.inr m))⟩
end

/-- Every published requirement is really asked for by the worker that
publishes it. -/
theorem exact (one : ∀ e e' k, owns e k → owns e' k → e = e')
    (all : List Recipe) (only : ∀ r ∈ all, ∃ e, r ∈ body e)
    (wf : ∀ e, ∀ r ∈ body e, within owns (owns e) r)
    (k : Nat) (h : published all k) : Asked body owns k := by
  apply (leastInterface (all.map forget) k).mp h
  intro s hs
  rcases List.mem_map.mp hs with ⟨r,hr,rfl⟩
  rcases only r hr with ⟨e,m⟩
  exact askedAll body owns one r (wf e r m) (fun _ o st => ⟨e,o,r,m,st⟩)
end Worker
