import Callbacks.Requests
namespace CallStudy
namespace Construction
open Spine
-- A vector position in a homogeneous group. The Boolean describes the
-- conversion at the place that actually supplies a value.
abbrev Parts := List (Bool × T)
def accepts (ps : Parts) (u : T) := ∀ p ∈ ps, fits p.1 p.2 u
instance (ps u) : Decidable (accepts ps u) := by unfold accepts; infer_instance
def finish (ps : Parts) (d : Option T) : Option T := do
  let t ← d.or ((ps.map Prod.snd).max?)
  if accepts ps t then some t else none

def chosen (ps : Parts) (d : Option T) (t : T) :=
  accepts ps t ∧ match d with
  | some k => k = t
  | none => (∃ p ∈ ps, p.2 = t) ∧ ∀ u, accepts ps u → t ≤ u

theorem exact (ps d t) : finish ps d = some t ↔ chosen ps d t := by
  cases d with
  | some k =>
    change (if accepts ps k then some k else none) = some t ↔ accepts ps t ∧ k = t
    split <;> grind
  | none =>
    change ((ps.map Prod.snd).max?.bind fun k =>
      if accepts ps k then some k else none) = some t ↔ _
    simp only [Option.bind_eq_some_iff,List.max?_eq_some_iff,List.mem_map,chosen]
    constructor
    · rintro ⟨k,⟨m,_⟩,ok⟩
      split at ok
      · next h =>
        cases ok
        refine ⟨h,m,?_⟩
        obtain ⟨p,hp,rfl⟩ := m
        exact fun u g => (g p hp).1
      · contradiction
    · rintro ⟨h,m,_⟩
      refine ⟨t,⟨m,?_⟩,ite_eq_left h⟩
      rintro _ ⟨p,hp,rfl⟩
      exact (h p hp).1

theorem order {ps qs : Parts} (h : ∀ p, p ∈ ps ↔ p ∈ qs) (d) :
    finish ps d = finish qs d := by
  apply Option.ext
  intro t
  cases d <;> simp only [exact,chosen,accepts,h]

theorem witness {ps : Parts} {t u : T} (p : finish ps none = some t) (q : accepts ps u) :
    t ≤ u := ((exact ..).mp p).2.2 u q

-- Collect the existing scalar components of a fresh vector, but finish a
-- callback at its own use. A producer never reads a neighbouring value.
inductive Form where
  | vector (ts : List T)
  | stored (t : T)
  | callback (b : Body)
  | joint (l r : Form)
  | sameSlot (e : Form)
  | binding (e : Form)
open Form

def gather : Form → Option T → Option Parts
  | vector xs,_ => some (xs.map fun t => (false,t))
  | stored t,_ => some [(true,t)]
  | callback b,d => (body b d).map fun t => [(true,t)]
  | joint l r,d => do return (← gather l d) ++ (← gather r d)
  | sameSlot x,d => gather x d
  | binding x,_ => do
    let ps ← gather x none
    let t ← finish ps none
    return [(true,t)]

def result (f : Form) (d : Option T) : Option T :=
  (gather f d).bind fun ps => finish ps d

theorem swap (l r d) : result (joint l r) d = result (joint r l) d := by
  unfold result
  simp only [gather]
  cases gather l d <;> cases gather r d <;> simp
  apply order
  simp [or_comm]

theorem regroup (a b c d) :
    gather (joint (joint a b) c) d = gather (joint a (joint b c)) d := by
  simp only [gather]
  cases gather a d <;> cases gather b d <;> cases gather c d <;> simp

def wrap : Nat → Form → Form
  | 0,x => x
  | n+1,x => sameSlot (wrap n x)

theorem depth (n x d) : gather (wrap n x) d = gather x d := by
  induction n <;> simp_all [wrap,gather]

def price := vector [2]
def rs := stored 3
def mapped := callback ⟨2,[]⟩

theorem distinguish : ∀ x y : T,
    (result (joint (vector [x]) (stored y)) none = some y ∧
     result (joint (callback ⟨x,[]⟩) (stored y)) none = none) ↔
      x = 2 ∧ y = 3 := by decide
theorem costs (n : Nat) :
    result (joint (wrap n price) rs) none = some 3 ∧
    result (joint (binding (wrap n price)) rs) none = none := by
  simp only [result,gather,depth]; decide
end Construction
end CallStudy
