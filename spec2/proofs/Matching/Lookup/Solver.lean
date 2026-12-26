import Matching.Lookup.Schedule
namespace Solver
open Visible Shape Schedule Authority
inductive Next (s : Sub) (js : List Job) where
 | malformed (j : Job) (m : j ∈ js) (bad : valid s j = false)
 | done (ok : ∀ j ∈ js, valid s j ∧ action s j = none)
 | step (j : Job) (rest : List Job) (more : Equations) (p : js.Perm (j::rest))
     (v : valid s j) (h : action s j = some more)

def pick (s : Sub) : (js : List Job) → Next s js
 | [] => .done (by simp)
 | j::js =>
   match v : valid s j with
   | false => .malformed j List.mem_cons_self v
   | true =>
     match e : action s j with
     | some es => .step j js es (.refl _) v e
     | none =>
       match pick s js with
       | .malformed i m a => .malformed i (List.mem_cons_of_mem _ m) a
       | .done ok => .done (by intro i a; rcases List.mem_cons.mp a with rfl|m; exact ⟨v,e⟩; exact ok i m)
       | .step i rest es p a b => .step i (j::rest) es ((p.cons j).trans (.swap _ _ _)) a b

def factors (s u : Sub) := ∀ i, act u (s i) = u i
def BestEarly (ps : Equations) (jobs : List Job) (s : Sub) :=
  modelsAll true ps jobs s ∧ ∀ u, modelsAll true ps jobs u → factors s u

inductive Answer (ps : Equations) (js : List Job) where
 | malformed
 | fail (bad : ∀ s r, ¬ modelsAll r ps js s)
 | ok (s : Sub) (rest : List Job) (b : BestEarly ps js s)
      (wait : ∀ j ∈ rest, action s j = none)
      (exactly : ∀ u, modelsAll false ps js u ↔
         factors s u ∧ ∀ j ∈ rest, holds false u j)

def run (ps : Equations) (js : List Job) : Answer ps js :=
  match solve ps with
  | .impossible bad => .fail (fun u _ h => bad u h.1)
  | .ok s a b =>
    match pick s js with
    | .malformed .. => .malformed
    | .done ok => .ok s js
        ⟨⟨a,fun j m => idle (ok j m).1 (ok j m).2⟩,fun u h => b u h.1⟩
        (fun j m => (ok j m).2)
        (fun u => by
          constructor
          · exact fun h => ⟨b u h.1,h.2⟩
          · rintro ⟨f,z⟩
            have e : act u ∘ s = u := funext f
            exact ⟨e ▸ Sharing.post a u,z⟩)
    | .step j rest more p v h =>
      match run (ps ++ more) rest with
      | .malformed => .malformed
      | .fail no => .fail (fun u r m => no u r ((move ⟨a,b⟩ v p h u r).mp m))
      | .ok t left best w e => .ok t left
          ⟨(move ⟨a,b⟩ v p h t true).mpr best.1,
            fun u m => best.2 u ((move ⟨a,b⟩ v p h u true).mp m)⟩
          w (fun u => (move ⟨a,b⟩ v p h u false).trans (e u))
termination_by js.length
decreasing_by have h := p.length_eq; simp at h; omega

-- Different schedules (including different equation orders) have
-- equivalent principal early assignments. The same head choices are
-- available and the residual call obligations describe the same uses.
theorem sameModels (e : ps.Perm qs) (p : js.Perm ks) (r : Bool) (s : Sub) :
    modelsAll r ps js s ↔ modelsAll r qs ks s := by
  simp only [modelsAll,OpenMatch.byMembership,e.mem_iff,p.mem_iff]

theorem order (e : ps.Perm qs) (p : js.Perm ks)
    (a : BestEarly ps js s) (b : BestEarly qs ks t) :
    factors s t ∧ factors t s :=
  ⟨a.2 t ((sameModels e p _ _).mpr b.1),b.2 s ((sameModels e p _ _).mp a.1)⟩

theorem readOnce (f : factors s t) (x : Shape) (h : Lookup.head (act s x) = some n) :
    Lookup.head (act t x) = some n := by
  have a := Lookup.stable _ t h
  rw [←comp,show act t ∘ s = t from funext f] at a
  exact a

theorem sameOwner (e : ps.Perm qs) (p : js.Perm ks)
    (a : BestEarly ps js s) (b : BestEarly qs ks t) (x : Shape) (n : Nat) :
    Lookup.head (act s x) = some n ↔ Lookup.head (act t x) = some n :=
  ⟨readOnce (order e p a b).1 x,readOnce (order e p a b).2 x⟩

theorem sameResidual {left right : List Job} (e : ps.Perm qs) (p : js.Perm ks)
    (a : ∀ u, modelsAll false ps js u ↔ factors s u ∧ ∀ j ∈ left, holds false u j)
    (b : ∀ u, modelsAll false qs ks u ↔ factors t u ∧ ∀ j ∈ right, holds false u j)
    (u : Sub) :
    (factors s u ∧ ∀ j ∈ left, holds false u j) ↔
    (factors t u ∧ ∀ j ∈ right, holds false u j) :=
  (a u).symm.trans ((sameModels e p _ u).trans (b u))

-- A solver stopped with unsupplied information reports waiting, not success.
inductive Status | malformed | conflict | waiting | complete deriving DecidableEq,Repr
def status (ps : Equations) (js : List Job) :=
  match run ps js with
  | .malformed => Status.malformed
  | .fail _ => .conflict
  | .ok s rest _ _ _ => if rest.all (fun j => match j with
      | .name _ => false
      | .edge x y => decideMatching (act s x) (act s y)) then .complete else .waiting
where
  decideMatching : Shape → Shape → Bool
    | atom a,atom b => (Strict.edges false).contains (a,b)
    | app f x,app g y => f == g && Strict.wraps f && stored x y
    | _,_ => false
  stored : Shape → Shape → Bool
    | atom a,atom b => (Strict.edges true).contains (a,b)
    | app f x,app g y => f == g && Strict.wraps f && stored x y
    | _,_ => false
end Solver
