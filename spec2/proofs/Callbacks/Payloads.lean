import Callbacks.Interfaces
import Callbacks.Extension
namespace CallStudy
namespace Payloads
open Slots Slots.Mode Slots.Answer Visible.Shape
open Spine (T)
open Signatures (Callback touches a)
open Closing (Decision)

-- One local class after the independent equations. Statements for enclosing
-- inputs remain at their owner. Entries denote established contributions.
-- Relax equality to scalar for candidate selection only, keeping its witness.
def parts (ps : Facts) : Construction.Parts :=
  ps.map fun p => (p.1 == view, p.2)

def settle (ps out : Facts) (rs : Construction.Parts) (d : Option T) :=
  match FinalCalls.resolve (parts ps) (parts out) rs d with
  | .fixed t => if legal (ps ++ out) t then Decision.fixed t else .reject
  | k => k

theorem partFits : ∀ m x t, fitsAt m x t → Spine.fits (m == view) x t := by
  intro m; cases m <;> decide
theorem partLegal (ps t) (h : legal ps t) : Construction.accepts (parts ps) t := by
  intro q hq
  obtain ⟨p,k,rfl⟩ := List.mem_map.mp hq
  exact partFits _ _ _ (h p k)

-- No other candidate could have passed the equality check. With evidence
-- from a local input (or otherwise a body), its witness must be in that list.
def witness (ps out : Facts) (d : Option T) (t : T) :=
  match d with
  | some v => v = t
  | none => ∃ p ∈ (if ps = [] then out else ps), p.2 = t

theorem candidate (ps out d t) (h : legal (ps ++ out) t) :
    Closing.choose (parts ps) (parts out) [] d = some t ↔ witness ps out d t := by
  have hp := partLegal _ _ h
  have eq : parts (ps ++ out) = parts ps ++ parts out := by simp [parts]
  rw [eq] at hp
  rw [Closing.comparison,Readers.success]
  have safe : Readers.safe [] t := by simp [Readers.safe]
  cases d with
  | some v =>
    simp [Construction.exact,Construction.chosen,safe,hp,witness]
  | none =>
    rw [Boundary.supplied]
    simp only [hp, safe, true_and, and_true]
    have same (xs : Facts) : (∃ p ∈ parts xs, p.2 = t) ↔ ∃ p ∈ xs, p.2 = t := by
      simp only [parts,List.mem_map]
      constructor
      · rintro ⟨_,⟨x,hx,rfl⟩,e⟩
        exact ⟨x,hx,e⟩
      · rintro ⟨x,hx,e⟩
        exact ⟨_,⟨x,hx,rfl⟩,e⟩
    have empty : parts ps = [] ↔ ps = [] := by simp [parts]
    rw [← eq, same, same]
    by_cases z : ps = [] <;> simp only [witness,z,ite_true,ite_false,
      List.nil_append,List.mem_append] <;> grind

theorem rule (ps out rs d t) :
    settle ps out rs d = .fixed t ↔
    legal (ps ++ out) t ∧ FinalCalls.meets rs t ∧
      (if ps = [] ∧ out = [] ∧ d = none then ∃ r ∈ rs, r.2 = t
       else witness ps out d t) := by
  have k : settle ps out rs d = .fixed t ↔
      legal (ps ++ out) t ∧ FinalCalls.resolve (parts ps) (parts out) rs d = .fixed t := by
    unfold settle
    cases FinalCalls.resolve (parts ps) (parts out) rs d <;> simp
    split <;> grind
  rw [k,FinalCalls.fixed]
  by_cases h : legal (ps ++ out) t
  · rw [candidate _ _ _ _ h]
    simp only [FinalCalls.emptyEvidence,parts,List.map_eq_nil_iff,h,true_and,and_comm]
  · simp [h]

theorem unfixed (ps out rs d q) :
    settle ps out rs d = .pending q ↔
      (ps = [] ∧ out = [] ∧ d = none) ∧ rs = [] ∧ q = [] := by
  have k := FinalCalls.pending (parts ps) (parts out) rs d q
  simp only [FinalCalls.emptyEvidence,parts,List.map_eq_nil_iff] at k
  rw [← k]
  unfold settle parts
  split <;> simp_all
  split <;> simp

theorem order (ps qs out alt : Facts) (rs ss : Construction.Parts) (d)
    (i : ps.Perm qs) (o : out.Perm alt) (r : rs.Perm ss) :
    settle ps out rs d = settle qs alt ss d := by
  unfold settle
  rw [FinalCalls.orderIndependent (parts ps) (parts qs) (parts out) (parts alt) rs ss d (i.map _) (o.map _) r]
  simp only [legal,(i.append o).mem_iff]
-- Keep only the numeric contributions here. Pending means that equations
-- and predicates survive outside this projection, never a default.
def expose (eqs : Visible.Equations) (slot : Visible.Shape) (cs : List Callback)
    (ps out : Facts) (rs : Construction.Parts) (d : Option T) : Option Facts :=
  match touches eqs slot cs with
  | none => none
  | some false => if out = [] ∧ rs = [] then some ps else none
  | some true =>
    match settle ps out rs d with
    | .fixed t => some [(rigid,t)]
    | .reject => none
    | .pending _ => some []

def combine (left right : Option Facts) (d : Option T) :=
  match left,right with
  | some xs,some ys => select (xs ++ ys) d
  | _,_ => reject

theorem symmetric (l r d) : combine l r d = combine r l d := by
  cases l <;> cases r <;> simp [combine]
  apply Slots.order
  simp [or_comm]

theorem unaffected (es s cs ps d) (h : touches es s cs = some false) :
    expose es s cs ps [] [] d = some ps := by simp [expose,h]

theorem failure (es s cs ps out rs d peers)
    (h : touches es s cs = some true) (f : settle ps out rs d = .reject) :
    combine (expose es s cs ps out rs d) peers d = reject := by
  simp [expose,h,f,combine]

-- A local decision and all peer facts. The criterion works in both
-- directions, including when some peer is a stored nominal value.
theorem fixedPeer (es s cs ps out rs d peers t u)
    (h : touches es s cs = some true) (f : settle ps out rs d = .fixed t) :
    combine (expose es s cs ps out rs d) (some peers) d = atType u ↔
      t = u ∧ legal peers t := by
  have hd : ∀ v, d = some v → v = t := by
    rintro v rfl
    have k := ((rule ..).mp f).2.2
    simpa [witness] using k
  simp only [expose,h,f,combine,List.cons_append,List.nil_append]
  cases d with
  | none =>
    rw [Slots.chosen]
    constructor
    · intro q
      have eq : t = u := q.1 (rigid,t) (by simp)
      exact ⟨eq,eq.symm ▸ (show legal peers u from fun p m => q.1 p (List.mem_cons_of_mem _ m))⟩
    · rintro ⟨rfl,k⟩
      exact ⟨by simpa [legal,fitsAt] using k, (rigid,t),by simp,rfl⟩
  | some v =>
    have e := hd v rfl
    subst v
    simp [Slots.directed,legal,fitsAt,and_comm]

-- A fresh lambda in Step also occurs in Job's first class.
def step : Callback := ⟨true,[a,Interfaces.numeric 1],a⟩
def later : Callback := ⟨true,[],a⟩
def one (t : T) : Facts := [(scalar,t)]
def check (ps out : Facts) (u : T) (d : Option T := none) :=
  combine (expose [] a [step] ps out [] d) (some (one u)) d

-- Established Int seed, fresh 0 seed, identity, independent destination.
#guard check (one 1) (one 3) 1 == reject
#guard check [] (one 3) 1 == atType 3
#guard check (one 2) [] 3 == reject
#guard check (one 2) [] 3 (some 3) == atType 3
#guard check (one 1) (one 3) 1 (some 3) == atType 3
#guard check [(rigid,1)] (one 3) 1 (some 3) == reject
#guard check [(view,2)] (one 3) 1 (some 3) == reject

-- Job(a,c): settling everything would freeze c at Nat. Waiting for
-- Finished(i,i) before checking the lambda would freeze a at Int.
def job (s : Visible.Shape) (ps out : Facts) :=
  combine (expose [] s [step] ps out [] none) (some (one 1)) none
#guard (job a [] (one 3),job (hole 1) (one 0) []) == (atType 3,atType 1)
#guard combine (expose [(a,hole 1)] (hole 1) [step] (one 0) [] [] none)
    (some (one 1)) none == reject
#guard settle (one 1) (one 3) [] none == .reject
#guard combine (some [(rigid,0)]) (some (one 1)) none == reject

-- Only the joined callbacks in the second example share return sites.
def delayed (xs : Facts) := expose [] a [later] [] xs [] none
#guard combine (delayed (one 2)) (delayed (one 3)) none == reject
#guard combine (delayed (one 2 ++ one 3)) (some []) none == atType 3
#guard combine (delayed (one 3)) (delayed (one 3)) none == atType 3

-- No concrete evidence, request only, and an existing callback signature.
#guard expose [] a [Signatures.predicate true] [] [] [] none == some []
#guard expose [] a [Signatures.predicate true] [] [] [(false,1)] none == some [(rigid,1)]
#guard expose [] a [Signatures.predicate false] [(rigid,1)] [] [] none == some [(rigid,1)]
-- A result-only fresh callback per constructor versus one constructor
-- checking a single argument made from a choice of two fresh callbacks.
theorem resultOnlyBoundary : ∀ x y : T,
    (combine (delayed (one x)) (delayed (one y)) none =
     combine (delayed (one x ++ one y)) (some []) none) ↔ x = y := by
  simp only [delayed,expose,Signatures.emptySystem]
  decide

-- With no independent destination, the peer's scalar is checked only
-- after the fresh lambda. This characterises every ground seed/output pair.
theorem seedAndPeer : ∀ x y z u : T,
    check (one x) (one y) z = atType u ↔ u = x ∧ y ≤ x ∧ z ≤ x := by
  simp only [check,expose,Signatures.emptySystem]
  decide
end Payloads
end CallStudy
